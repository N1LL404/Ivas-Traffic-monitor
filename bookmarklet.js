javascript: void (function () {
    /* ═══════════════════════════════════════════════════════════
       IVASMS WebSocket Capture Bookmarklet
       Hooks into Socket.IO WS frames, parses send_message_test,
       displays live + allows CSV/TXT export
       ═══════════════════════════════════════════════════════════ */

    if (window.__ivasms_capture) { alert('Capture is already running!'); return; }
    window.__ivasms_capture = true;

    var captured = [];
    var paused = false;
    var filterText = '';

    /* ── Dedup: track recent message fingerprints to prevent duplicates ── */
    var recentKeys = new Set();
    function dedupKey(d) { return (d.termination_id || '') + '|' + (d.test_number || '') + '|' + (d.message || '').slice(0, 40); }
    function isDuplicate(d) {
        var k = dedupKey(d);
        if (recentKeys.has(k)) return true;
        recentKeys.add(k);
        setTimeout(function () { recentKeys.delete(k); }, 500);
        return false;
    }

    /* ── Styles ── */
    var style = document.createElement('style');
    style.textContent = `
#wscp-panel{position:fixed;top:10px;right:10px;width:820px;height:600px;background:#0d1117;border:1px solid #30363d;border-radius:12px;z-index:2147483647;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;color:#c9d1d9;display:flex;flex-direction:column;box-shadow:0 16px 48px rgba(0,0,0,.6);resize:both;overflow:hidden;min-width:500px;min-height:300px}
#wscp-header{display:flex;align-items:center;justify-content:space-between;padding:10px 16px;background:linear-gradient(135deg,#161b22,#1c2333);border-bottom:1px solid #30363d;cursor:move;user-select:none;flex-shrink:0}
#wscp-header h3{margin:0;font-size:14px;font-weight:600;color:#58a6ff;display:flex;align-items:center;gap:8px}
#wscp-header h3 .dot{width:8px;height:8px;border-radius:50%;background:#3fb950;display:inline-block;animation:wscp-pulse 2s infinite}
@keyframes wscp-pulse{0%,100%{opacity:1}50%{opacity:.3}}
#wscp-toolbar{display:flex;gap:6px;padding:8px 16px;background:#161b22;border-bottom:1px solid #21262d;flex-shrink:0;flex-wrap:wrap;align-items:center}
.wscp-btn{padding:5px 12px;border:1px solid #30363d;border-radius:6px;background:#21262d;color:#c9d1d9;font-size:12px;cursor:pointer;transition:all .2s;font-family:inherit}
.wscp-btn:hover{background:#30363d;border-color:#58a6ff}
.wscp-btn.active{background:#1f6feb;border-color:#58a6ff;color:#fff}
.wscp-btn.danger{border-color:#f85149}.wscp-btn.danger:hover{background:#da3633;color:#fff}
.wscp-btn.export{border-color:#3fb950}.wscp-btn.export:hover{background:#238636;color:#fff}
#wscp-filter{flex:1;min-width:120px;padding:5px 10px;border:1px solid #30363d;border-radius:6px;background:#0d1117;color:#c9d1d9;font-size:12px;outline:none;font-family:inherit}
#wscp-filter:focus{border-color:#58a6ff}
#wscp-filter::placeholder{color:#484f58}
#wscp-count{font-size:11px;color:#8b949e;white-space:nowrap}
#wscp-table-wrap{flex:1;overflow:auto;padding:0}
#wscp-table{width:100%;border-collapse:collapse;font-size:12px}
#wscp-table thead{position:sticky;top:0;z-index:1}
#wscp-table th{background:#161b22;padding:8px 10px;text-align:left;font-weight:600;color:#8b949e;border-bottom:2px solid #30363d;font-size:11px;text-transform:uppercase;letter-spacing:.5px}
#wscp-table td{padding:6px 10px;border-bottom:1px solid #21262d;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:top}
#wscp-table tr{transition:background .15s}
#wscp-table tr:hover{background:#161b22}
#wscp-table tr.new-row{animation:wscp-flash .6s}
@keyframes wscp-flash{from{background:#1f6feb33}to{background:transparent}}
.wscp-country{display:inline-flex;align-items:center;gap:4px;padding:2px 6px;background:#21262d;border-radius:4px;font-size:11px}
.wscp-cli{color:#d2a8ff;font-weight:600}
.wscp-time{color:#484f58;font-size:11px}
.wscp-msg{color:#8b949e;max-width:260px}
#wscp-close{background:none;border:none;color:#8b949e;font-size:18px;cursor:pointer;padding:4px 8px;border-radius:4px}
#wscp-close:hover{background:#21262d;color:#f85149}
.wscp-badge{display:inline-block;padding:1px 6px;border-radius:10px;font-size:10px;font-weight:600;background:#1f6feb33;color:#58a6ff;margin-left:6px}
`;
    document.head.appendChild(style);

    /* ── Panel HTML ── */
    var panel = document.createElement('div');
    panel.id = 'wscp-panel';
    panel.innerHTML = `
<div id="wscp-header">
  <h3><span class="dot"></span>WS Capture<span class="wscp-badge" id="wscp-live">LIVE</span></h3>
  <button id="wscp-close">&times;</button>
</div>
<div id="wscp-toolbar">
  <button class="wscp-btn active" id="wscp-pause">⏸ Pause</button>
  <button class="wscp-btn export" id="wscp-export-csv">📥 Export CSV</button>
  <button class="wscp-btn export" id="wscp-export-txt">📄 Export TXT</button>
  <button class="wscp-btn danger" id="wscp-clear">🗑 Clear</button>
  <input id="wscp-filter" placeholder="Filter by country, cli, number..." />
  <span id="wscp-count">0 messages</span>
</div>
<div id="wscp-table-wrap">
  <table id="wscp-table">
    <thead><tr>
      <th>#</th><th>Time</th><th>Country</th><th>Termination</th><th>Test Number</th><th>CLI</th><th>Message</th>
    </tr></thead>
    <tbody id="wscp-tbody"></tbody>
  </table>
</div>`;
    document.body.appendChild(panel);

    /* ── Dragging ── */
    var header = document.getElementById('wscp-header');
    var isDragging = false, dx = 0, dy = 0;
    header.addEventListener('mousedown', function (e) {
        if (e.target.id === 'wscp-close') return;
        isDragging = true;
        var r = panel.getBoundingClientRect();
        dx = e.clientX - r.left; dy = e.clientY - r.top;
        e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
        if (!isDragging) return;
        panel.style.left = (e.clientX - dx) + 'px';
        panel.style.top = (e.clientY - dy) + 'px';
        panel.style.right = 'auto';
    });
    document.addEventListener('mouseup', function () { isDragging = false; });

    /* ── Controls ── */
    document.getElementById('wscp-close').onclick = function () {
        panel.remove(); style.remove();
        window.__ivasms_capture = false;
    };

    var pauseBtn = document.getElementById('wscp-pause');
    pauseBtn.onclick = function () {
        paused = !paused;
        pauseBtn.textContent = paused ? '▶ Resume' : '⏸ Pause';
        pauseBtn.classList.toggle('active', !paused);
        document.getElementById('wscp-live').textContent = paused ? 'PAUSED' : 'LIVE';
        document.getElementById('wscp-live').style.background = paused ? '#f8514933' : '#1f6feb33';
        document.getElementById('wscp-live').style.color = paused ? '#f85149' : '#58a6ff';
        document.querySelector('#wscp-header .dot').style.background = paused ? '#f85149' : '#3fb950';
    };

    document.getElementById('wscp-clear').onclick = function () {
        captured = [];
        document.getElementById('wscp-tbody').innerHTML = '';
        updateCount();
    };

    document.getElementById('wscp-filter').addEventListener('input', function (e) {
        filterText = e.target.value.toLowerCase();
        renderAll();
    });

    function updateCount() {
        var shown = document.querySelectorAll('#wscp-tbody tr:not([style*="display: none"])').length;
        document.getElementById('wscp-count').textContent = shown + ' / ' + captured.length + ' messages';
    }

    /* ── Export CSV ── */
    document.getElementById('wscp-export-csv').onclick = function () {
        if (!captured.length) { alert('No data to export'); return; }
        var lines = ['termination_name,test_number,cli,message'];
        captured.forEach(function (d) {
            var msg = '"' + d.message.replace(/"/g, '""') + '"';
            lines.push('"' + d.termination_name + '","' + d.test_number + '","' + d.cli + '",' + msg);
        });
        download(lines.join('\n'), 'ivasms_capture_' + ts() + '.csv', 'text/csv');
    };

    /* ── Export TXT ── */
    document.getElementById('wscp-export-txt').onclick = function () {
        if (!captured.length) { alert('No data to export'); return; }
        var lines = ['termination_name | test_number | cli | message', '─'.repeat(80)];
        captured.forEach(function (d) {
            lines.push(d.termination_name + ' | ' + d.test_number + ' | ' + d.cli + ' | ' + d.message.replace(/\n/g, ' '));
        });
        download(lines.join('\n'), 'ivasms_capture_' + ts() + '.txt', 'text/plain');
    };

    function ts() { var d = new Date(); return d.getFullYear() + '' + (d.getMonth() + 1) + d.getDate() + '_' + d.getHours() + d.getMinutes(); }
    function download(content, name, type) {
        var b = new Blob([content], { type: type + ';charset=utf-8' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(b);
        a.download = name; a.click(); URL.revokeObjectURL(a.href);
    }

    /* ── Render ── */
    function renderRow(d, idx, animate) {
        var tr = document.createElement('tr');
        if (animate) tr.className = 'new-row';
        var search = (d.country_iso + ' ' + d.termination_name + ' ' + d.test_number + ' ' + d.cli + ' ' + d.message).toLowerCase();
        if (filterText && search.indexOf(filterText) === -1) tr.style.display = 'none';
        tr.innerHTML =
            '<td style="color:#484f58">' + (idx + 1) + '</td>' +
            '<td class="wscp-time">' + d.time + '</td>' +
            '<td><span class="wscp-country">' + d.country_iso.toUpperCase() + '</span></td>' +
            '<td>' + esc(d.termination_name) + '</td>' +
            '<td style="color:#79c0ff">' + esc(d.test_number) + '</td>' +
            '<td class="wscp-cli">' + esc(d.cli) + '</td>' +
            '<td class="wscp-msg" title="' + esc(d.message) + '">' + esc(d.message.replace(/\n/g, ' ')) + '</td>';
        return tr;
    }
    function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

    function renderAll() {
        var tbody = document.getElementById('wscp-tbody');
        tbody.innerHTML = '';
        captured.forEach(function (d, i) { tbody.appendChild(renderRow(d, i, false)); });
        updateCount();
    }

    function addMessage(data) {
        if (paused) return;
        if (isDuplicate(data)) return;
        var now = new Date();
        data.time = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '.' + String(now.getMilliseconds()).padStart(3, '0');
        captured.push(data);
        var tbody = document.getElementById('wscp-tbody');
        tbody.appendChild(renderRow(data, captured.length - 1, true));
        var wrap = document.getElementById('wscp-table-wrap');
        wrap.scrollTop = wrap.scrollHeight;
        updateCount();
    }

    /* ── WebSocket Hook ── */
    function handleMsg(raw) {
        if (typeof raw !== 'string') return;
        var match = raw.match(/^42\["send_message_test",(.+)\]$/s);
        if (!match) return;
        try {
            var obj = JSON.parse(match[1]);
            addMessage({
                termination_id: obj.termination_id || '',
                country_iso: obj.country_iso || '',
                termination_name: obj.termination_name || '',
                test_number: obj.test_number || '',
                cli: obj.cli || '',
                message: obj.message || ''
            });
        } catch (e) { }
    }

    var OrigWS = window.WebSocket;
    var ProxiedWS = function (url, protocols) {
        var ws = protocols ? new OrigWS(url, protocols) : new OrigWS(url);

        /* Attach exactly ONE listener for our capture */
        ws.addEventListener('message', function (e) {
            handleMsg(typeof e.data === 'string' ? e.data : '');
        });

        return ws;
    };
    ProxiedWS.prototype = OrigWS.prototype;
    ProxiedWS.CONNECTING = OrigWS.CONNECTING;
    ProxiedWS.OPEN = OrigWS.OPEN;
    ProxiedWS.CLOSING = OrigWS.CLOSING;
    ProxiedWS.CLOSED = OrigWS.CLOSED;
    window.WebSocket = ProxiedWS;

    /* Hook any existing socket.io sockets (only once per object) */
    var hookedSet = new WeakSet();
    function hookExistingSocket() {
        var candidates = ['socket', 'ws', '_socket', 'io'];
        candidates.forEach(function (name) {
            try {
                var s = window[name];
                if (s && typeof s.on === 'function' && !hookedSet.has(s)) {
                    hookedSet.add(s);
                    s.on('send_message_test', function (data) { addMessage(data); });
                }
            } catch (e) { }
        });
        /* Also try Socket.IO manager transport */
        try {
            if (window.io) {
                var mgr = window.io.managers || window.io;
                if (mgr && mgr.engine && mgr.engine.transport) {
                    var transport = mgr.engine.transport;
                    if (transport.ws && !transport.ws.__wscp_hooked) {
                        transport.ws.__wscp_hooked = true;
                        var origOnMsg = transport.ws.onmessage;
                        transport.ws.onmessage = function (e) {
                            if (typeof e.data === 'string') handleMsg(e.data);
                            if (origOnMsg) origOnMsg.call(transport.ws, e);
                        };
                    }
                }
            }
        } catch (e) { }
    }
    hookExistingSocket();

    /* Poll for new sockets (stops after 60s) */
    var pollCount = 0;
    var poller = setInterval(function () {
        pollCount++;
        if (pollCount > 60) { clearInterval(poller); return; }
        hookExistingSocket();
    }, 1000);

    console.log('%c[WS Capture] ✅ Bookmarklet loaded! Monitoring WebSocket messages...', 'color:#3fb950;font-weight:bold;font-size:14px');
})();
