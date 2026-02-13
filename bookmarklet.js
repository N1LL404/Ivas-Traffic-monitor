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
/* ── Panel entrance ── */
@keyframes wscp-panelIn{0%{opacity:0;transform:scale(.92) translateY(20px)}100%{opacity:1;transform:scale(1) translateY(0)}}
@keyframes wscp-pulse{0%,100%{opacity:1;box-shadow:0 0 6px #3fb950}50%{opacity:.35;box-shadow:0 0 2px #3fb950}}
@keyframes wscp-flash{0%{background:linear-gradient(90deg,#1f6feb22,#58a6ff18)}100%{background:transparent}}
@keyframes wscp-slideIn{0%{opacity:0;transform:translateX(12px)}100%{opacity:1;transform:translateX(0)}}
@keyframes wscp-badgePulse{0%,100%{box-shadow:0 0 4px #58a6ff55}50%{box-shadow:0 0 10px #58a6ff99}}
@keyframes wscp-gradientShift{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
@keyframes wscp-shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}

/* ── Panel ── */
#wscp-panel{position:fixed;top:10px;right:10px;width:860px;height:620px;background:rgba(13,17,23,.92);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(48,54,61,.6);border-radius:16px;z-index:2147483647;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;color:#c9d1d9;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.7),0 0 0 1px rgba(88,166,255,.08),inset 0 1px 0 rgba(255,255,255,.04);resize:both;overflow:hidden;min-width:500px;min-height:300px;animation:wscp-panelIn .4s cubic-bezier(.16,1,.3,1) both}

/* ── Header ── */
#wscp-header{display:flex;align-items:center;justify-content:space-between;padding:12px 18px;background:linear-gradient(135deg,rgba(22,27,34,.95),rgba(28,35,51,.95));border-bottom:1px solid rgba(48,54,61,.5);cursor:move;user-select:none;flex-shrink:0;position:relative}
#wscp-header::after{content:'';position:absolute;bottom:0;left:18px;right:18px;height:1px;background:linear-gradient(90deg,transparent,#58a6ff33,#d2a8ff22,transparent)}
#wscp-header h3{margin:0;font-size:14px;font-weight:700;color:#e2e8f0;display:flex;align-items:center;gap:8px;letter-spacing:.3px}
#wscp-header h3 .dot{width:9px;height:9px;border-radius:50%;background:#3fb950;display:inline-block;animation:wscp-pulse 2s ease-in-out infinite;flex-shrink:0}

/* ── Toolbar ── */
#wscp-toolbar{display:flex;gap:8px;padding:10px 18px;background:rgba(22,27,34,.85);border-bottom:1px solid rgba(33,38,45,.7);flex-shrink:0;flex-wrap:wrap;align-items:center}
.wscp-btn{padding:6px 14px;border:1px solid rgba(48,54,61,.8);border-radius:8px;background:rgba(33,38,45,.9);color:#c9d1d9;font-size:12px;cursor:pointer;transition:all .25s cubic-bezier(.16,1,.3,1);font-family:inherit;font-weight:500;position:relative;overflow:hidden}
.wscp-btn::before{content:'';position:absolute;inset:0;background:linear-gradient(135deg,rgba(255,255,255,.04),transparent);opacity:0;transition:opacity .25s}
.wscp-btn:hover{transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,.3)}.wscp-btn:hover::before{opacity:1}
.wscp-btn:active{transform:translateY(0) scale(.97);transition-duration:.1s}
.wscp-btn.active{background:linear-gradient(135deg,#1f6feb,#388bfd);border-color:#58a6ff;color:#fff;box-shadow:0 0 16px rgba(31,111,235,.3)}
.wscp-btn.danger{border-color:rgba(248,81,73,.4)}.wscp-btn.danger:hover{background:linear-gradient(135deg,#da3633,#f85149);color:#fff;border-color:#f85149;box-shadow:0 0 16px rgba(248,81,73,.25)}
.wscp-btn.export{border-color:rgba(63,185,80,.4)}.wscp-btn.export:hover{background:linear-gradient(135deg,#238636,#2ea043);color:#fff;border-color:#3fb950;box-shadow:0 0 16px rgba(63,185,80,.25)}

/* ── Filter ── */
#wscp-filter{flex:1;min-width:130px;padding:6px 12px;border:1px solid rgba(48,54,61,.7);border-radius:8px;background:rgba(13,17,23,.8);color:#c9d1d9;font-size:12px;outline:none;font-family:inherit;transition:all .25s}
#wscp-filter:focus{border-color:#58a6ff;box-shadow:0 0 0 3px rgba(88,166,255,.12)}
#wscp-filter::placeholder{color:#484f58}
#wscp-count{font-size:11px;color:#8b949e;white-space:nowrap;font-weight:500}

/* ── Table ── */
#wscp-table-wrap{flex:1;overflow:auto;padding:0;scroll-behavior:smooth}
#wscp-table-wrap::-webkit-scrollbar{width:6px;height:6px}
#wscp-table-wrap::-webkit-scrollbar-track{background:transparent}
#wscp-table-wrap::-webkit-scrollbar-thumb{background:rgba(88,166,255,.18);border-radius:3px}
#wscp-table-wrap::-webkit-scrollbar-thumb:hover{background:rgba(88,166,255,.35)}
#wscp-table{width:100%;border-collapse:collapse;font-size:12px}
#wscp-table thead{position:sticky;top:0;z-index:1}
#wscp-table th{background:rgba(22,27,34,.98);padding:9px 12px;text-align:left;font-weight:600;color:#7d8590;border-bottom:2px solid rgba(48,54,61,.6);font-size:10.5px;text-transform:uppercase;letter-spacing:.8px;backdrop-filter:blur(6px)}
#wscp-table td{padding:7px 12px;border-bottom:1px solid rgba(33,38,45,.6);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle;transition:all .2s}
#wscp-table tr{transition:all .2s ease}
#wscp-table tbody tr:nth-child(even){background:rgba(22,27,34,.3)}
#wscp-table tbody tr:hover{background:rgba(31,111,235,.08)!important}
#wscp-table tbody tr:hover td{color:#e2e8f0}
#wscp-table tr.new-row{animation:wscp-flash .8s ease-out,wscp-slideIn .35s cubic-bezier(.16,1,.3,1)}

/* ── Cell styles ── */
.wscp-country{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;background:linear-gradient(135deg,rgba(33,38,45,.9),rgba(48,54,61,.5));border-radius:6px;font-size:11px;font-weight:600;letter-spacing:.5px;border:1px solid rgba(48,54,61,.4)}
.wscp-cli{color:#d2a8ff;font-weight:600;text-shadow:0 0 12px rgba(210,168,255,.15)}
.wscp-time{color:#484f58;font-size:11px;font-variant-numeric:tabular-nums}
.wscp-msg{color:#8b949e;max-width:260px}
.wscp-idx{color:#30363d;font-variant-numeric:tabular-nums;font-size:11px}
.wscp-num{color:#79c0ff;font-weight:500}

/* ── Close button ── */
#wscp-close{background:none;border:none;color:#8b949e;font-size:20px;cursor:pointer;padding:4px 10px;border-radius:6px;transition:all .2s;line-height:1}
#wscp-close:hover{background:rgba(248,81,73,.12);color:#f85149;transform:scale(1.1)}
#wscp-close:active{transform:scale(.95)}

/* ── Live badge ── */
.wscp-badge{display:inline-block;padding:2px 8px;border-radius:12px;font-size:10px;font-weight:700;background:linear-gradient(135deg,rgba(31,111,235,.25),rgba(88,166,255,.15));color:#58a6ff;margin-left:8px;letter-spacing:.6px;animation:wscp-badgePulse 3s ease-in-out infinite;border:1px solid rgba(88,166,255,.2)}

/* ── Empty state ── */
#wscp-empty{text-align:center;padding:60px 20px;color:#484f58;font-size:13px}
#wscp-empty .icon{font-size:36px;margin-bottom:12px;opacity:.5}
`;
    document.head.appendChild(style);

    /* ── Panel HTML ── */
    var panel = document.createElement('div');
    panel.id = 'wscp-panel';
    panel.innerHTML = `
<div id="wscp-header">
  <h3><span class="dot"></span>📡 WS Capture<span class="wscp-badge" id="wscp-live">● LIVE</span></h3>
  <button id="wscp-close">&times;</button>
</div>
<div id="wscp-toolbar">
  <button class="wscp-btn active" id="wscp-pause">⏸ Pause</button>
  <button class="wscp-btn export" id="wscp-export-csv">📥 CSV</button>
  <button class="wscp-btn export" id="wscp-export-txt">📄 TXT</button>
  <button class="wscp-btn danger" id="wscp-clear">🗑 Clear</button>
  <input id="wscp-filter" placeholder="🔍 Filter by country, cli, number..." />
  <span id="wscp-count">0 messages</span>
</div>
<div id="wscp-table-wrap">
  <table id="wscp-table">
    <thead><tr>
      <th>#</th><th>⏱ Time</th><th>🌍 Country</th><th>Termination</th><th>Test Number</th><th>📞 CLI</th><th>💬 Message</th>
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
            '<td class="wscp-idx">' + (idx + 1) + '</td>' +
            '<td class="wscp-time">' + d.time + '</td>' +
            '<td><span class="wscp-country">' + d.country_iso.toUpperCase() + '</span></td>' +
            '<td>' + esc(d.termination_name) + '</td>' +
            '<td class="wscp-num">' + esc(d.test_number) + '</td>' +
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
        var wrap = document.getElementById('wscp-table-wrap');
        /* Only auto-scroll if user is already near the bottom (within 100px) */
        var nearBottom = (wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight) < 100;
        tbody.appendChild(renderRow(data, captured.length - 1, true));
        if (nearBottom) {
            wrap.scrollTop = wrap.scrollHeight;
        }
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
