    (function () {
      "use strict";
      var STORAGE_KEY = "stockwise-catalog-v2";
      var LOW_STOCK_LIMIT = 10;
      var catalog = window.STOCKWISE_CATALOG;
      if (!Array.isArray(catalog) || !catalog.length) throw new Error("The Excel item catalogue could not be loaded.");
      var defaultData = {
        brands: ["Item catalog"],
        items: catalog.map(function (entry) {
          return { id: "catalog:" + entry.code, name: entry.name, brand: "Item catalog", sku: entry.code, qty: Math.floor(Math.random() * 100) + 1, updatedAt: null };
        }),
        activity: []
      };
      var data = loadData();
      var currentView = "add-item";
      var currentRole = "coordinator";
      var selectedItemId = null;
      var scanner = null;
      var invoiceItems = [];
      var invoiceNumber = null;

      function clone(value) { return JSON.parse(JSON.stringify(value)); }
      function loadData() {
        try {
          var saved = localStorage.getItem(STORAGE_KEY);
          if (!saved) {
            var initialData = clone(defaultData);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(initialData));
            return initialData;
          }
          var parsed = JSON.parse(saved);
          if (!parsed || !Array.isArray(parsed.items)) throw new Error("Saved inventory has an invalid format.");
          if (!Array.isArray(parsed.activity)) parsed.activity = [];
          var savedByCode = new Map(parsed.items.map(function (item) { return [String(item.sku).toLowerCase(), item]; }));
          var freshItems = defaultData.items.map(function (item) {
            var savedItem = savedByCode.get(item.sku.toLowerCase());
            return savedItem ? Object.assign({}, item, { qty: Number.isInteger(savedItem.qty) && savedItem.qty >= 0 ? savedItem.qty : 0, updatedAt: savedItem.updatedAt || null }) : item;
          });
          parsed.items = freshItems;
          parsed.brands = ["Item catalog"];
          return parsed;
        } catch (error) {
          console.error("Could not load saved inventory:", error);
          return clone(defaultData);
        }
      }
      function persist() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
        catch (error) { console.error("Could not save inventory:", error); toast("Could not save data in this browser.", true); }
      }
      function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, function (char) {
          return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
        });
      }
      function fmtDate(value) {
        if (!value) return "—";
        var date = new Date(value);
        if (isNaN(date.getTime())) return "—";
        return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      }
      function timeAgo(value) {
        var diff = Math.max(0, Date.now() - new Date(value).getTime());
        var minutes = Math.floor(diff / 60000);
        if (minutes < 1) return "Just now";
        if (minutes < 60) return minutes + " min ago";
        var hours = Math.floor(minutes / 60);
        if (hours < 24) return hours + " hr ago";
        return Math.floor(hours / 24) + " days ago";
      }
      function toast(message, error) {
        var root = document.getElementById("toast-root");
        root.innerHTML = '<div class="toast" style="' + (error ? "background:#963f34" : "") + '">' + escapeHtml(message) + "</div>";
        window.setTimeout(function () { root.innerHTML = ""; }, 3000);
      }
      function addActivity(text, icon) {
        data.activity.unshift({ text: text, icon: icon, at: new Date().toISOString() });
        data.activity = data.activity.slice(0, 8);
      }
      function getItem(id) { return data.items.find(function (item) { return item.id === id; }); }
      function getQrPayload(item, quantity) {
        return "STOCKWISE:" + item.sku + (Number.isSafeInteger(quantity) && quantity > 0 ? "|QTY=" + quantity : "");
      }
      function statusClass(qty) { return qty === 0 ? "empty" : qty <= LOW_STOCK_LIMIT ? "low" : ""; }
      function itemRow(item, includeQr) {
        return "<tr><td><div class=\"item-name\">" + escapeHtml(item.name) + "</div><div class=\"item-sku\">" + escapeHtml(item.sku) + "</div></td>" +
          "<td><span class=\"brand-tag\">" + escapeHtml(item.brand) + "</span></td><td><span class=\"stock-badge " + statusClass(item.qty) + "\">" + item.qty + "</span></td>" +
          "<td>" + escapeHtml(item.sku) + "</td><td>" + fmtDate(item.updatedAt) + "</td>" +
          (includeQr ? "<td><button class=\"icon-button show-qr\" data-id=\"" + escapeHtml(item.id) + "\" aria-label=\"Show QR code\" title=\"Show QR code\">▦</button></td>" : "") + "</tr>";
      }
      function renderStats() {
        var units = data.items.reduce(function (sum, item) { return sum + item.qty; }, 0);
        var low = data.items.filter(function (item) { return item.qty <= LOW_STOCK_LIMIT; }).length;
        var brandCount = new Set(data.items.map(function (item) { return item.brand; })).size;
        var cards = [
          ["Total items", data.items.length, "Unique products in inventory", "▤"],
          ["Units in stock", units.toLocaleString(), "Across all brands", "▥"],
          ["Brands", brandCount, "Brands with stock", "◈"],
          ["Low stock", low, "Items at 10 units or less", "↘"]
        ];
        document.getElementById("stats").innerHTML = cards.map(function (card) {
          return '<div class="stat-card"><div class="stat-top"><span>' + card[0] + '</span><span class="stat-icon">' + card[3] + '</span></div><div class="stat-value">' + card[1] + '</div><div class="stat-foot">' + card[2] + "</div></div>";
        }).join("");
      }
      function renderChart() {
        var totals = data.brands.map(function (brand) {
          return { brand: brand, qty: data.items.filter(function (item) { return item.brand === brand; }).reduce(function (sum, item) { return sum + item.qty; }, 0) };
        }).filter(function (row) { return row.qty > 0; }).sort(function (a, b) { return b.qty - a.qty; }).slice(0, 6);
        var max = Math.max.apply(null, totals.map(function (row) { return row.qty; }).concat([1]));
        document.getElementById("brand-chart").innerHTML = totals.length ? totals.map(function (row) {
          return '<div class="brand-row"><span class="brand-row-name">' + escapeHtml(row.brand) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(3, row.qty / max * 100) + '%"></div></div><span class="brand-count">' + row.qty + " units</span></div>";
        }).join("") : '<div class="empty-state">No stock by brand yet.</div>';
      }
      function renderActivity() {
        var root = document.getElementById("activity-list");
        if (!data.activity.length) {
          root.innerHTML = '<div class="activity-item"><div class="activity-mark">✓</div><div class="activity-copy"><strong>All caught up</strong><br>New stock changes will appear here.<div class="activity-time">Waiting for activity</div></div></div>';
          return;
        }
        root.innerHTML = data.activity.slice(0, 4).map(function (entry) {
          return '<div class="activity-item"><div class="activity-mark">' + escapeHtml(entry.icon || "•") + '</div><div class="activity-copy">' + escapeHtml(entry.text) + '<div class="activity-time">' + timeAgo(entry.at) + "</div></div></div>";
        }).join("");
      }
      function renderLowStock() {
        var items = data.items.filter(function (item) { return item.qty <= LOW_STOCK_LIMIT; }).sort(function (a, b) { return a.qty - b.qty; });
        document.getElementById("low-stock-body").innerHTML = items.length ? items.map(function (item) {
          return "<tr><td><div class=\"item-name\">" + escapeHtml(item.name) + "</div></td><td><span class=\"brand-tag\">" + escapeHtml(item.brand) + "</span></td><td><span class=\"stock-badge " + statusClass(item.qty) + "\">" + item.qty + "</span></td><td>" + escapeHtml(item.sku) + "</td><td>" + fmtDate(item.updatedAt) + "</td></tr>";
        }).join("") : '<tr><td colspan="5" class="empty-state">No low stock items. Nice work!</td></tr>';
      }
      function renderInventory() {
        var search = document.getElementById("inventory-search").value.trim().toLowerCase();
        var brand = document.getElementById("brand-filter").value;
        var items = data.items.filter(function (item) {
          return (!brand || item.brand === brand) && (!search || (item.name + " " + item.sku + " " + item.brand).toLowerCase().indexOf(search) >= 0);
        });
        document.getElementById("inventory-count").textContent = items.length + (items.length === 1 ? " item" : " items") + " · " + data.items.reduce(function (sum, item) { return sum + item.qty; }, 0) + " units total";
        document.getElementById("inventory-body").innerHTML = items.length ? items.map(function (item) { return itemRow(item, true); }).join("") : '<tr><td colspan="6" class="empty-state">No matching items found.</td></tr>';
      }
      function renderBrands() {
        var brandFilter = document.getElementById("brand-filter");
        var selectedFilter = brandFilter.value;
        brandFilter.innerHTML = '<option value="">All items</option><option value="Item catalog">Excel catalog</option>';
        if (selectedFilter) brandFilter.value = selectedFilter;
        document.getElementById("catalog-count").textContent = catalog.length.toLocaleString() + " items loaded from items.xlsx";
        document.getElementById("admin-catalog-count").textContent = catalog.length.toLocaleString();
      }
      function renderCatalogResults() {
        var input = document.getElementById("catalog-item");
        var results = document.getElementById("catalog-results");
        var term = input.value.trim().toLowerCase();
        if (!term) {
          results.hidden = true;
          input.setAttribute("aria-expanded", "false");
          return;
        }
        var matches = data.items.filter(function (item) {
          return (item.sku + " " + item.name).toLowerCase().indexOf(term) >= 0;
        });
        results.innerHTML = matches.length
          ? '<div class="catalog-results-count">' + matches.length.toLocaleString() + (matches.length === 1 ? " matching item" : " matching items") + "</div>" +
            matches.map(function (item) {
              return '<button class="catalog-result" type="button" role="option" data-code="' + escapeHtml(item.sku) + '"><span class="catalog-result-name">' + escapeHtml(item.name) + '</span><span class="catalog-result-code">' + escapeHtml(item.sku) + '</span><span class="catalog-result-stock">Available · ' + item.qty + "</span></button>";
            }).join("")
          : '<div class="catalog-results-empty">No items match “' + escapeHtml(input.value.trim()) + '”.</div>';
        results.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }
      function selectCatalogItem(item) {
        if (!item) return;
        var input = document.getElementById("catalog-item");
        input.value = item.sku + " | " + item.name;
        document.getElementById("catalog-results").hidden = true;
        input.setAttribute("aria-expanded", "false");
        document.getElementById("selected-catalog-name").textContent = item.name;
        document.getElementById("selected-catalog-code").textContent = item.sku;
        document.getElementById("selected-catalog-qty").textContent = "Available: " + item.qty;
        document.getElementById("selected-catalog-preview").hidden = false;
        document.getElementById("invoice-qty").focus();
      }
      function render() {
        renderStats(); renderChart(); renderActivity(); renderLowStock(); renderBrands(); renderInventory();
        document.querySelectorAll(".admin-only").forEach(function (element) { element.hidden = currentRole !== "admin"; });
        document.querySelectorAll(".coordinator-only").forEach(function (element) { element.hidden = currentRole !== "coordinator"; });
        document.querySelectorAll(".stores-only").forEach(function (element) { element.hidden = currentRole !== "stores"; });
      }
      function setView(view) {
        if (view === "admin" && currentRole !== "admin") { toast("Admin panel is available in Admin demo mode.", true); return; }
        if (view === "add-item" && currentRole !== "coordinator") { toast("Invoice QR labels are for Sales Coordinator demo mode.", true); return; }
        if (view === "store-out" && currentRole !== "stores") { toast("Stock IN / OUT is for Stores demo mode.", true); return; }
        if ((view === "dashboard" || view === "inventory") && currentRole !== "admin") { toast("Choose Admin demo mode to view the dashboard.", true); return; }
        currentView = view;
        document.querySelectorAll(".view").forEach(function (section) { section.hidden = section.id !== "view-" + view; });
        document.querySelectorAll(".nav-button").forEach(function (button) { button.classList.toggle("active", button.dataset.view === view); });
        var labels = { dashboard: "Dashboard", inventory: "Inventory", "add-item": "Invoice QR", "store-out": "Stock IN / OUT", admin: "Admin panel" };
        document.getElementById("crumb").textContent = labels[view] || "Dashboard";
        if (view !== "store-out") stopScanner();
        if (view === "inventory") renderInventory();
      }
      function findCatalogItem(value) {
        var term = value.trim();
        if (!term) return null;
        var code = term.split(" | ")[0].trim();
        var byCode = data.items.find(function (item) { return item.sku.toLowerCase() === code.toLowerCase(); });
        if (byCode) return byCode;
        var matchingNames = data.items.filter(function (item) { return item.name.toLowerCase() === term.toLowerCase(); });
        return matchingNames.length === 1 ? matchingNames[0] : null;
      }
      function renderInvoice() {
        var body = document.getElementById("invoice-body");
        var button = document.getElementById("generate-invoice-qrs");
        button.disabled = invoiceItems.length === 0;
        if (!invoiceItems.length) {
          body.innerHTML = '<tr><td colspan="4" class="empty-state">Search the Excel catalogue and add invoice items.</td></tr>';
          return;
        }
        body.innerHTML = invoiceItems.map(function (line, index) {
          return '<tr><td><div class="item-name">' + escapeHtml(line.name) + '</div></td><td>' + escapeHtml(line.sku) + '</td><td>' + line.qty + '</td><td><button class="icon-button remove-invoice-item" data-index="' + index + '" aria-label="Remove item">×</button></td></tr>';
        }).join("");
      }
      function makeInvoiceNumber() {
        var date = new Date();
        var datePart = date.getFullYear() + String(date.getMonth() + 1).padStart(2, "0") + String(date.getDate()).padStart(2, "0");
        var timePart = String(date.getHours()).padStart(2, "0") + String(date.getMinutes()).padStart(2, "0");
        return "INV-" + datePart + "-" + timePart + "-" + Math.random().toString(36).slice(2, 5).toUpperCase();
      }
      function showInvoiceQrs() {
        if (!invoiceItems.length) { toast("Add at least one invoice item first.", true); return; }
        if (!invoiceNumber) invoiceNumber = makeInvoiceNumber();
        var root = document.getElementById("modal-root");
        var labels = invoiceItems.map(function (line, index) {
          return '<article class="qr-label-card"><div id="invoice-qr-' + index + '"></div><div class="qr-label-name">' + escapeHtml(line.name) + '</div><div class="qr-label-code">' + escapeHtml(line.sku) + ' · Qty ' + line.qty + "</div></article>";
        }).join("");
        root.innerHTML = '<div class="overlay" id="qr-overlay"><div class="modal print-target" role="dialog" aria-modal="true" aria-labelledby="qr-title"><button class="modal-close" id="close-qr" aria-label="Close">×</button><h2 id="qr-title">Invoice QR labels</h2><p>Each QR contains the item code and invoice quantity.</p><div class="qr-label-grid">' + labels + '</div><div class="modal-actions"><button class="button button-primary" id="print-qr">Print QR labels</button><button class="button button-secondary" id="print-invoice">Print invoice</button><button class="button button-secondary" id="done-qr">Done</button></div></div></div>';
        if (!window.QRCode) { toast("QR generator did not load. Check your internet connection.", true); return; }
        invoiceItems.forEach(function (line, index) {
          new QRCode(document.getElementById("invoice-qr-" + index), { text: getQrPayload(line, line.qty), width: 140, height: 140, correctLevel: QRCode.CorrectLevel.M });
        });
        document.getElementById("close-qr").addEventListener("click", closeQr);
        document.getElementById("done-qr").addEventListener("click", closeQr);
        document.getElementById("qr-overlay").addEventListener("click", function (event) { if (event.target.id === "qr-overlay") closeQr(); });
        document.getElementById("print-qr").addEventListener("click", function () { window.print(); });
        document.getElementById("print-invoice").addEventListener("click", showPrintableInvoice);
      }
      function showPrintableInvoice() {
        if (!invoiceItems.length) { toast("Add at least one invoice item first.", true); return; }
        if (!invoiceNumber) invoiceNumber = makeInvoiceNumber();
        var totalQty = invoiceItems.reduce(function (sum, line) { return sum + line.qty; }, 0);
        var rows = invoiceItems.map(function (line, index) {
          return "<tr><td>" + (index + 1) + '</td><td class="invoice-code">' + escapeHtml(line.sku) + '</td><td class="invoice-description">' + escapeHtml(line.name) + "</td><td class=\"invoice-quantity\">" + line.qty.toLocaleString() + "</td></tr>";
        }).join("");
        var root = document.getElementById("modal-root");
        root.innerHTML = '<div class="overlay" id="invoice-overlay"><section class="modal invoice-modal print-target" role="dialog" aria-modal="true" aria-labelledby="print-invoice-title"><button class="modal-close" id="close-invoice" aria-label="Close">×</button><header class="invoice-heading"><div><div class="invoice-brand">Stockwise</div><h2 id="print-invoice-title">Item Invoice</h2></div><dl class="invoice-meta"><div><dt>Invoice No.</dt><dd>' + escapeHtml(invoiceNumber) + '</dd></div><div><dt>Date</dt><dd>' + new Date().toLocaleDateString() + '</dd></div></dl></header><table class="invoice-lines"><thead><tr><th>#</th><th>Item code</th><th>Description</th><th class="invoice-quantity">Qty</th></tr></thead><tbody>' + rows + '</tbody><tfoot><tr><th colspan="3">Total quantity</th><th class="invoice-quantity">' + totalQty.toLocaleString() + '</th></tr></tfoot></table><div class="invoice-note">Printed from the Stockwise demo inventory.</div><div class="modal-actions"><button class="button button-primary" id="confirm-print-invoice">Print invoice</button><button class="button button-secondary" id="back-to-qr">Back to QR labels</button><button class="button button-secondary" id="done-invoice">Done</button></div></section></div>';
        document.getElementById("close-invoice").addEventListener("click", closeQr);
        document.getElementById("done-invoice").addEventListener("click", closeQr);
        document.getElementById("invoice-overlay").addEventListener("click", function (event) { if (event.target.id === "invoice-overlay") closeQr(); });
        document.getElementById("confirm-print-invoice").addEventListener("click", function () { window.print(); });
        document.getElementById("back-to-qr").addEventListener("click", showInvoiceQrs);
      }
      function showQr(item) {
        var root = document.getElementById("modal-root");
        root.innerHTML = '<div class="overlay" id="qr-overlay"><div class="modal print-target" role="dialog" aria-modal="true" aria-labelledby="qr-title"><button class="modal-close" id="close-qr" aria-label="Close">×</button><h2 id="qr-title">Item QR code</h2><p>Stores can scan this code to issue stock.</p><div class="qr-wrap"><div id="qr-output"></div></div><div class="qr-label">' + escapeHtml(item.name) + '</div><div class="qr-meta">' + escapeHtml(item.brand) + " · " + escapeHtml(item.sku) + " · " + item.qty + ' units available</div><div class="modal-actions"><button class="button button-secondary" id="print-qr">Print QR</button><button class="button button-primary" id="done-qr">Done</button></div></div></div>';
        if (window.QRCode) {
          new QRCode(document.getElementById("qr-output"), { text: getQrPayload(item), width: 176, height: 176, correctLevel: QRCode.CorrectLevel.M });
        } else {
          document.getElementById("qr-output").innerHTML = '<div class="scan-placeholder">QR library could not load. Check your internet connection and reload.</div>';
        }
        document.getElementById("close-qr").addEventListener("click", closeQr);
        document.getElementById("done-qr").addEventListener("click", closeQr);
        document.getElementById("qr-overlay").addEventListener("click", function (event) { if (event.target.id === "qr-overlay") closeQr(); });
        document.getElementById("print-qr").addEventListener("click", function () { window.print(); });
      }
      function closeQr() { document.getElementById("modal-root").innerHTML = ""; }
      function showScanResult(message, isError) {
        var result = document.getElementById("scan-result");
        result.innerHTML = '<div class="scan-result' + (isError ? " error" : "") + '">' + escapeHtml(message) + "</div>";
      }
      function findByScan(raw) {
        var value = raw.trim();
        var scannedQr = value.toUpperCase().indexOf("STOCKWISE:") === 0;
        var requestedQty = null;
        if (scannedQr) {
          var parts = value.slice("STOCKWISE:".length).split("|");
          value = parts.shift().trim();
          var encodedQty = parts.find(function (part) { return /^QTY=/i.test(part.trim()); });
          if (encodedQty) {
            requestedQty = Number(encodedQty.trim().slice(4));
            if (!Number.isSafeInteger(requestedQty) || requestedQty < 1) {
              showScanResult("QR quantity is invalid. Generate a new item QR label.", true);
              return;
            }
          } else {
            requestedQty = 1;
          }
        }
        var item = data.items.find(function (entry) { return entry.sku.toLowerCase() === value.toLowerCase(); });
        if (!item) {
          selectedItemId = null;
          document.getElementById("issue-form").hidden = true;
          document.getElementById("selected-item").hidden = false;
          document.getElementById("selected-item").textContent = "No item found for that QR code or SKU.";
          showScanResult("Item not found. Check the QR code or SKU and try again.", true);
          return;
        }
        selectedItemId = item.id;
        document.getElementById("selected-item").hidden = true;
        document.getElementById("issue-form").hidden = false;
        document.getElementById("selected-item-label").innerHTML = "<strong>" + escapeHtml(item.name) + "</strong><br>" + escapeHtml(item.brand) + " · " + escapeHtml(item.sku) + " · <strong>" + item.qty + " units available</strong>";
        if (scannedQr) document.getElementById("movement-type").value = "out";
        refreshMovementForm(requestedQty);
        if (scannedQr && requestedQty > item.qty) {
          showScanResult("QR requests " + requestedQty + " units, but only " + item.qty + " are available. Reduce the quantity before issuing.", true);
        } else if (scannedQr) {
          showScanResult("QR scanned. Stock OUT is selected with quantity " + requestedQty + ".", false);
        } else {
          showScanResult("Item found. Current balance: " + item.qty + ". Enter the movement quantity.", false);
        }
      }
      function refreshMovementForm(quantity) {
        var item = getItem(selectedItemId);
        if (!item) return;
        var movement = document.getElementById("movement-type").value;
        var qtyInput = document.getElementById("issue-qty");
        var submit = document.querySelector("#issue-form button[type=submit]");
        var isOutOfStock = movement === "out" && item.qty <= 0;
        qtyInput.max = movement === "out" ? String(item.qty) : "";
        qtyInput.value = isOutOfStock ? "" : Number.isSafeInteger(quantity) && quantity > 0 ? String(quantity) : "1";
        qtyInput.disabled = isOutOfStock;
        submit.disabled = isOutOfStock;
        submit.textContent = movement === "in" ? "Confirm stock IN" : "Confirm stock OUT";
      }
      function stopScanner() {
        if (!scanner) return;
        var activeScanner = scanner;
        scanner = null;
        activeScanner.stop().then(function () { return activeScanner.clear(); }).catch(function (error) { console.warn("Could not stop QR scanner:", error); });
        document.getElementById("start-scan").hidden = false;
        document.getElementById("stop-scan").hidden = true;
        document.getElementById("scan-area").innerHTML = '<div class="scan-placeholder"><span class="scan-symbol">⌗</span>Camera preview appears here when scanning starts</div>';
      }
      function startScanner() {
        if (!window.Html5Qrcode) { showScanResult("QR scanner could not load. Check your internet connection, or enter an SKU manually.", true); return; }
        if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
          showScanResult("Camera scanning requires HTTPS or localhost. You can enter the SKU manually.", true); return;
        }
        scanner = new Html5Qrcode("scan-area");
        document.getElementById("start-scan").hidden = true;
        document.getElementById("stop-scan").hidden = false;
        scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, function (decodedText) {
          document.getElementById("manual-sku").value = decodedText;
          findByScan(decodedText);
          stopScanner();
        }, function () {}).catch(function (error) {
          console.warn("Could not start QR scanner:", error);
          scanner = null;
          document.getElementById("start-scan").hidden = false;
          document.getElementById("stop-scan").hidden = true;
          document.getElementById("scan-area").innerHTML = '<div class="scan-placeholder"><span class="scan-symbol">⌗</span>Could not start the camera. Check browser permission and camera availability.</div>';
          showScanResult("Camera did not start. Allow camera access or enter the SKU manually.", true);
        });
      }

      document.querySelectorAll(".nav-button").forEach(function (button) {
        button.addEventListener("click", function () { setView(button.dataset.view); });
      });
      document.querySelectorAll("[data-go]").forEach(function (button) {
        button.addEventListener("click", function () { setView(button.dataset.go); });
      });
      document.getElementById("role-select").addEventListener("change", function (event) {
        currentRole = event.target.value;
        document.getElementById("avatar").textContent = currentRole === "admin" ? "AD" : currentRole === "coordinator" ? "SC" : "ST";
        render();
        setView(currentRole === "coordinator" ? "add-item" : currentRole === "stores" ? "store-out" : "dashboard");
      });
      document.getElementById("inventory-search").addEventListener("input", renderInventory);
      document.getElementById("brand-filter").addEventListener("change", renderInventory);
      document.getElementById("catalog-item").addEventListener("input", function () {
        document.getElementById("selected-catalog-preview").hidden = true;
        renderCatalogResults();
      });
      document.getElementById("catalog-item").addEventListener("keydown", function (event) {
        var results = document.getElementById("catalog-results");
        if (event.key === "Escape") {
          results.hidden = true;
          event.target.setAttribute("aria-expanded", "false");
        } else if (event.key === "ArrowDown" && !results.hidden) {
          var firstResult = results.querySelector(".catalog-result");
          if (firstResult) { event.preventDefault(); firstResult.focus(); }
        }
      });
      document.getElementById("catalog-results").addEventListener("click", function (event) {
        var button = event.target.closest(".catalog-result");
        if (!button) return;
        var item = data.items.find(function (entry) { return entry.sku === button.dataset.code; });
        selectCatalogItem(item);
      });
      document.addEventListener("click", function (event) {
        if (event.target.closest(".catalog-search")) return;
        var input = document.getElementById("catalog-item");
        document.getElementById("catalog-results").hidden = true;
        input.setAttribute("aria-expanded", "false");
      });
      document.getElementById("inventory-body").addEventListener("click", function (event) {
        var button = event.target.closest(".show-qr");
        if (button) {
          var item = getItem(button.dataset.id);
          if (item) showQr(item);
        }
      });
      document.getElementById("invoice-item-form").addEventListener("submit", function (event) {
        event.preventDefault();
        var item = findCatalogItem(document.getElementById("catalog-item").value);
        var qty = Number(document.getElementById("invoice-qty").value);
        if (!item) { toast("Choose an item from the imported Excel catalogue.", true); return; }
        if (!Number.isSafeInteger(qty) || qty < 1) { toast("Enter a valid invoice quantity.", true); return; }
        if (!invoiceItems.length) invoiceNumber = null;
        var existing = invoiceItems.find(function (line) { return line.sku === item.sku; });
        if (existing) {
          if (!Number.isSafeInteger(existing.qty + qty)) { toast("The combined quantity is too large.", true); return; }
          existing.qty += qty;
        } else {
          invoiceItems.push({ sku: item.sku, name: item.name, qty: qty });
        }
        document.getElementById("invoice-item-form").reset();
        renderInvoice();
        toast("Item added to invoice QR list.");
      });
      document.getElementById("invoice-body").addEventListener("click", function (event) {
        var button = event.target.closest(".remove-invoice-item");
        if (!button) return;
        invoiceItems.splice(Number(button.dataset.index), 1);
        if (!invoiceItems.length) invoiceNumber = null;
        renderInvoice();
      });
      document.getElementById("generate-invoice-qrs").addEventListener("click", showInvoiceQrs);
      document.getElementById("start-scan").addEventListener("click", startScanner);
      document.getElementById("stop-scan").addEventListener("click", stopScanner);
      document.getElementById("find-item").addEventListener("click", function () { findByScan(document.getElementById("manual-sku").value); });
      document.getElementById("manual-sku").addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); findByScan(event.target.value); }
      });
      document.getElementById("movement-type").addEventListener("change", refreshMovementForm);
      document.getElementById("issue-form").addEventListener("submit", function (event) {
        event.preventDefault();
        var item = getItem(selectedItemId);
        var qty = Number(document.getElementById("issue-qty").value);
        var movement = document.getElementById("movement-type").value;
        if (!item) { toast("Find an item before recording stock.", true); return; }
        if (!Number.isSafeInteger(qty) || qty < 1) { toast("Enter a valid movement quantity.", true); return; }
        if (movement === "out" && qty > item.qty) { toast("Only " + item.qty + " units are available.", true); return; }
        if (movement === "in" && !Number.isSafeInteger(item.qty + qty)) { toast("The resulting stock quantity is too large.", true); return; }
        item.qty = movement === "in" ? item.qty + qty : item.qty - qty;
        item.updatedAt = new Date().toISOString();
        var label = movement === "in" ? "Received " : "Issued ";
        addActivity(label + qty + " units of " + item.name, movement === "in" ? "+" : "−");
        persist(); render(); findByScan(item.sku);
        toast(qty + " units " + (movement === "in" ? "received" : "issued") + ". Stock updated.");
      });
      document.getElementById("reset-demo").addEventListener("click", function () {
        if (!window.confirm("Reset all item stock balances and activity?")) return;
        data = clone(defaultData);
        persist(); render(); setView("dashboard"); toast("Demo data restored.");
      });
      document.addEventListener("keydown", function (event) { if (event.key === "Escape") closeQr(); });
      render();
      renderInvoice();
      setView("add-item");
    }());
