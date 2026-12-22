'use strict';
'require view';
'require rpc';
'require dom';

var callStatus = rpc.declare({ object: 'quicksetup', method: 'status', expect: {} });
var callDetectWan = rpc.declare({ object: 'quicksetup', method: 'detect_wan', expect: {} });
var callVerifyWan = rpc.declare({ object: 'quicksetup', method: 'verify_wan', expect: {} });
var callScanWifi = rpc.declare({ object: 'quicksetup', method: 'scan_wifi', expect: {} });
var callApply = rpc.declare({
	object: 'quicksetup',
	method: 'apply',
	params: [
		'apply_wan', 'op_mode', 'wan_proto', 'pppoe_user', 'pppoe_pass',
		'static_ip', 'static_mask', 'static_gw', 'static_dns',
		'ap_ip_mode', 'ap_ip', 'ap_mask', 'ap_gw',
		'rep_radio', 'rep_ssid', 'rep_enc', 'rep_key',
		'apply_wifi', 'merged', 'ssid5', 'ssid24', 'wifi_key',
		'avoid_dfs', 'ft_enabled', 'accurate_traffic',
		'apply_admin', 'admin_mode', 'admin_pass', 'mark_completed'
	],
	expect: {}
});
var callSkip = rpc.declare({ object: 'quicksetup', method: 'skip', expect: {} });

var TEA_NAMES = ['Matcha', 'MilkTea', 'BobaTea', 'ChaiTea', 'Oolong', 'EarlGrey', 'Jasmine', 'Hojicha'];

function svgIcon(pathHtml, size) {
	var s = size || 16;
	var span = document.createElement('span');
	span.style.display = 'inline-flex';
	span.style.alignItems = 'center';
	span.innerHTML = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + pathHtml + '</svg>';
	return span;
}

var ICON_PATHS = {
	zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
	globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
	wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
	lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
	check: '<path d="M20 6 9 17l-5-5"/>',
	alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
	refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
	cable: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h.01M10 12h.01M14 12h.01M18 12h.01"/>',
	radio: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/>'
};

function escapeWifiField(s) {
	return String(s || '').replace(/([\\;,:"])/g, '\\$1');
}

/* Pure-JS ISO/IEC 18004 QR Code Generator (V1-L .. V5-L, 100% offline & scannable) */
function makeQrElement(text, sizePx) {
	var bytes = Array.from(new TextEncoder().encode(text));
	var specs = [
		{ ver: 1, dim: 21, dataCw: 19, ecCw: 7,  align: [] },
		{ ver: 2, dim: 25, dataCw: 34, ecCw: 10, align: [6, 18] },
		{ ver: 3, dim: 29, dataCw: 55, ecCw: 15, align: [6, 22] },
		{ ver: 4, dim: 33, dataCw: 80, ecCw: 20, align: [6, 26] },
		{ ver: 5, dim: 37, dataCw: 108, ecCw: 26, align: [6, 30] }
	];
	var spec = specs[specs.length - 1];
	for (var si = 0; si < specs.length; si++) {
		if (bytes.length + 2 <= specs[si].dataCw) { spec = specs[si]; break; }
	}
	var dim = spec.dim;
	var bits = [];
	function pushBits(val, len) {
		for (var i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
	}
	pushBits(4, 4);
	pushBits(bytes.length, 8);
	for (var bi = 0; bi < bytes.length; bi++) pushBits(bytes[bi], 8);
	var maxBits = spec.dataCw * 8;
	for (var ti = 0; ti < 4 && bits.length < maxBits; ti++) bits.push(0);
	while (bits.length % 8 !== 0) bits.push(0);
	var data = [];
	for (var di = 0; di < bits.length; di += 8) {
		var v = 0;
		for (var dj = 0; dj < 8; dj++) v = (v << 1) | bits[di + dj];
		data.push(v);
	}
	var pads = [0xEC, 0x11];
	for (var pi = 0; data.length < spec.dataCw; pi++) data.push(pads[pi & 1]);

	var gfExp = new Uint8Array(512), gfLog = new Uint8Array(256);
	var gx = 1;
	for (var gi = 0; gi < 255; gi++) {
		gfExp[gi] = gx; gfLog[gx] = gi;
		gx = (gx << 1) ^ (gx & 0x80 ? 0x11D : 0);
	}
	for (var gi2 = 255; gi2 < 512; gi2++) gfExp[gi2] = gfExp[gi2 - 255];
	function gfMul(a, b) { return (a && b) ? gfExp[gfLog[a] + gfLog[b]] : 0; }

	var gen = [1];
	for (var ei = 0; ei < spec.ecCw; ei++) {
		var next = new Array(gen.length + 1).fill(0);
		for (var ej = 0; ej < gen.length; ej++) {
			next[ej] ^= gen[ej];
			next[ej + 1] ^= gfMul(gen[ej], gfExp[ei]);
		}
		gen = next;
	}
	var rem = new Array(spec.ecCw).fill(0);
	for (var ri = 0; ri < data.length; ri++) {
		var factor = data[ri] ^ rem.shift();
		rem.push(0);
		for (var rj = 0; rj < spec.ecCw; rj++) rem[rj] ^= gfMul(gen[rj + 1], factor);
	}
	var codewords = data.concat(rem);

	var grid = [], func = [];
	for (var r0 = 0; r0 < dim; r0++) {
		grid.push(new Int8Array(dim));
		func.push(new Uint8Array(dim));
	}
	function setMod(r, c, val, isFunc) {
		if (r < 0 || r >= dim || c < 0 || c >= dim) return;
		grid[r][c] = val ? 1 : 0;
		if (isFunc) func[r][c] = 1;
	}
	function drawFinder(fr, fc) {
		for (var dr = -1; dr <= 7; dr++) {
			for (var dc = -1; dc <= 7; dc++) {
				var inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
				var dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
				setMod(fr + dr, fc + dc, dark, true);
			}
		}
	}
	drawFinder(0, 0);
	drawFinder(0, dim - 7);
	drawFinder(dim - 7, 0);
	for (var ti2 = 8; ti2 < dim - 8; ti2++) {
		setMod(6, ti2, (ti2 & 1) === 0, true);
		setMod(ti2, 6, (ti2 & 1) === 0, true);
	}
	for (var ai = 0; ai < spec.align.length; ai++) {
		for (var aj = 0; aj < spec.align.length; aj++) {
			var ar = spec.align[ai], ac = spec.align[aj];
			if ((ar === 6 && ac === 6) || (ar === 6 && ac === dim - 7) || (ar === dim - 7 && ac === 6)) continue;
			for (var adr = -2; adr <= 2; adr++) {
				for (var adc = -2; adc <= 2; adc++) {
					setMod(ar + adr, ac + adc, Math.max(Math.abs(adr), Math.abs(adc)) !== 1, true);
				}
			}
		}
	}
	for (var fi = 0; fi < 9; fi++) {
		if (fi !== 6) { setMod(8, fi, 0, true); setMod(fi, 8, 0, true); }
	}
	for (var fi2 = 0; fi2 < 8; fi2++) {
		setMod(8, dim - 1 - fi2, 0, true);
		setMod(dim - 1 - fi2, 8, 0, true);
	}
	setMod(dim - 8, 8, 1, true);

	var bitIdx = 0, totalBits = codewords.length * 8;
	for (var col = dim - 1; col >= 1; col -= 2) {
		if (col === 6) col--;
		var upward = (((dim - 1 - col) >> 1) & 1) === 0;
		for (var step = 0; step < dim; step++) {
			var row = upward ? (dim - 1 - step) : step;
			for (var dx = 0; dx < 2; dx++) {
				var cc = col - dx;
				if (func[row][cc]) continue;
				var b = 0;
				if (bitIdx < totalBits) {
					b = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
					bitIdx++;
				}
				if (((row + cc) & 1) === 0) b ^= 1;
				grid[row][cc] = b;
			}
		}
	}

	var fmtData = (1 << 3) | 0;
	var remFmt = fmtData << 10;
	for (var fbi = 14; fbi >= 10; fbi--) {
		if ((remFmt >> fbi) & 1) remFmt ^= (0x537 << (fbi - 10));
	}
	var fmtBits = ((fmtData << 10) | remFmt) ^ 0x5412;
	function fBit(idx) { return (fmtBits >> idx) & 1; }
	for (var k = 0; k <= 5; k++) grid[8][k] = fBit(14 - k);
	grid[8][7] = fBit(8);
	grid[8][8] = fBit(7);
	grid[7][8] = fBit(6);
	for (var k2 = 0; k2 <= 5; k2++) grid[5 - k2][8] = fBit(5 - k2);
	for (var k3 = 0; k3 < 8; k3++) grid[8][dim - 1 - k3] = fBit(k3);
	for (var k4 = 0; k4 < 7; k4++) grid[dim - 1 - k4][8] = fBit(14 - k4);

	var pad = 3, full = dim + pad * 2, rects = '';
	for (var mr = 0; mr < dim; mr++) {
		for (var mc = 0; mc < dim; mc++) {
			if (grid[mr][mc]) rects += '<rect x="' + (mc + pad) + '" y="' + (mr + pad) + '" width="1" height="1"/>';
		}
	}
	var box = document.createElement('div');
	box.className = 'qs-qr-frame';
	box.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (sizePx || 148) + '" height="' + (sizePx || 148) + '" viewBox="0 0 ' + full + ' ' + full + '" shape-rendering="crispEdges"><rect width="' + full + '" height="' + full + '" fill="#ffffff"/><g fill="#18181b">' + rects + '</g></svg>';
	return box;
}

return view.extend({
	load: function() {
		return callStatus();
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	render: function(st) {
		st = st || {};

		var path = window.location.pathname || '';
		var explicit = path.indexOf('/admin/quicksetup') !== -1;
		var dashUrl = st.has_maofan ? L.url('admin', 'dashboard') : L.url('admin', 'status', 'overview');
		if (st.completed && !explicit) {
			window.location.replace(dashUrl);
			return E('div', {});
		}

		if (!document.getElementById('qs-style-link')) {
			var link = document.createElement('link');
			link.id = 'qs-style-link';
			link.rel = 'stylesheet';
			link.href = L.resource('quicksetup/quicksetup.css') + '?v=1.2.0';
			document.head.appendChild(link);
		}

		var firstBoot = !st.completed;
		if (firstBoot) {
			document.body.classList.add('qs-firstboot-locked');
		} else {
			document.body.classList.remove('qs-firstboot-locked');
		}

		var wan = st.wan || {};
		var wifi = st.wifi || {};
		var ap = st.ap || {};
		var rep = st.repeater || {};
		var curSsid5 = wifi.ssid5 || 'Matcha';
		if (curSsid5 === 'ImmortalWrt' || curSsid5 === 'OpenWrt') curSsid5 = 'Matcha';
		var curSsid24 = wifi.ssid24 || (curSsid5 + '-2.4G');
		if (curSsid24 === 'ImmortalWrt' || curSsid24 === 'OpenWrt') curSsid24 = curSsid5 + '-2.4G';

		var state = {
			firstBoot: firstBoot,
			confirmSkip: false,
			screen: firstBoot ? 'wan' : 'home',
			teaIdx: 0,
			opMode: st.op_mode || 'router',
			detecting: false,
			detectInfo: null,
			wanProto: wan.proto || 'dhcp',
			pppoeUser: wan.username || '',
			pppoePass: wan.password || '',
			staticIp: (wan.proto === 'static' && wan.ip) ? wan.ip : '',
			staticMask: wan.mask || '255.255.255.0',
			staticGw: (wan.proto === 'static' && wan.gateway) ? wan.gateway : '',
			staticDns: wan.dns || '1.1.1.1, 8.8.8.8',
			apIpMode: ap.ip_mode || 'dhcp',
			apIp: ap.ip || '',
			apMask: ap.mask || '255.255.255.0',
			apGw: ap.gateway || '',
			scanningWifi: false,
			scanResults: null,
			scanErr: '',
			repRadio: rep.radio || wifi.r5 || 'radio1',
			repSsid: rep.ssid || '',
			repEnc: rep.enc || 'sae-mixed',
			repKey: rep.key || '',
			showRepPass: false,
			merged: !!wifi.merged,
			ssid5: curSsid5,
			ssid24: curSsid24,
			wifiKey: wifi.key || '',
			avoidDfs: wifi.avoid_dfs !== false,
			ftEnabled: !!wifi.ft_enabled,
			accurateTraffic: st.accurate_traffic !== false,
			adminMode: (firstBoot || !st.has_password) ? 'custom' : 'keep',
			adminPass1: '',
			adminPass2: '',
			showPppPass: false,
			showWifiPass: false,
			showAdminPass: false,
			showAdvanced: false,
			qrBand: '5g',
			touchedWan: firstBoot,
			touchedWifi: firstBoot,
			touchedAdmin: false,
			errorMsg: '',
			verifyInfo: null
		};

		var root = E('div', { 'class': 'qs-root' });

		function dismissNoPasswordBanner() {
			var alerts = document.querySelectorAll('.alert-message.warning');
			for (var i = 0; i < alerts.length; i++) {
				if (alerts[i].querySelector('a[href*="admin/system/admin"]')) {
					alerts[i].parentNode && alerts[i].parentNode.removeChild(alerts[i]);
				}
			}
		}

		function protoLabel(p) {
			if (p === 'pppoe') return 'PPPoE 撥號';
			if (p === 'dhcp') return '動態 IP';
			return '靜態 IP';
		}

		function modeSummaryLabel() {
			if (state.opMode === 'ap') return '有線 AP 模式（副機）';
			if (state.opMode === 'repeater') return '同網段無線中繼（relayd）';
			return '路由器模式 · ' + protoLabel(state.wanProto);
		}

		function validIpv4(ip) {
			var m = String(ip || '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
			if (!m) return false;
			for (var i = 1; i <= 4; i++) {
				var n = parseInt(m[i], 10);
				if (isNaN(n) || n < 0 || n > 255) return false;
			}
			return true;
		}

		function validateStep1() {
			if (state.opMode === 'router') {
				if (state.wanProto === 'pppoe' && (!state.pppoeUser.trim() || !state.pppoePass)) {
					return '請輸入寬頻帳號與密碼（若尚未申請或還沒插線，可先切換「動態 IP」繼續）';
				}
				if (state.wanProto === 'static' && (!validIpv4(state.staticIp) || !validIpv4(state.staticMask) || !validIpv4(state.staticGw))) {
					return '請輸入正確的 IP 位址、子網路遮罩與預設閘道';
				}
			} else if (state.opMode === 'ap') {
				if (state.apIpMode === 'static' && (!validIpv4(state.apIp) || !validIpv4(state.apMask) || !validIpv4(state.apGw))) {
					return '請輸入正確的 AP 管理 IP、子網路遮罩與主路由器閘道';
				}
			} else if (state.opMode === 'repeater') {
				if (!state.repSsid.trim()) {
					return '請從掃描清單選擇上游 Wi-Fi，或手動輸入上游 Wi-Fi 名稱';
				}
				if (state.repEnc !== 'none' && (state.repKey.length < 8 || state.repKey.length > 63)) {
					return '請輸入上游 Wi-Fi 密碼（長度 8–63 字元）';
				}
			}
			return '';
		}

		function doDetectWan() {
			state.detecting = true;
			state.errorMsg = '';
			renderAll();
			callDetectWan().then(function(res) {
				state.detecting = false;
				state.detectInfo = res || { result: 'static', carrier: true };
				if (state.opMode === 'router' && res && (res.result === 'pppoe' || res.result === 'dhcp')) {
					state.wanProto = res.result;
				}
				renderAll();
			}).catch(function() {
				state.detecting = false;
				state.detectInfo = { result: 'static', carrier: true };
				renderAll();
			});
		}

		function doScanWifi() {
			state.scanningWifi = true;
			state.scanErr = '';
			renderAll();
			callScanWifi().then(function(res) {
				state.scanningWifi = false;
				if (res && res.ok && Array.isArray(res.networks)) {
					state.scanResults = res.networks;
				} else {
					state.scanResults = [];
					state.scanErr = (res && res.error) ? res.error : '無法掃描附近 Wi-Fi，可直接手動輸入名稱';
				}
				renderAll();
			}).catch(function() {
				state.scanningWifi = false;
				state.scanResults = [];
				state.scanErr = '掃描逾時，可直接手動輸入上游 Wi-Fi 名稱';
				renderAll();
			});
		}

		function doApply(opts) {
			state.errorMsg = '';
			var returnScreen = state.screen;
			var doWan = !!opts.wan;
			var doWifi = !!opts.wifi;
			var doAdmin = !!opts.admin;

			if (doWan) {
				var step1Err = validateStep1();
				if (step1Err) {
					state.errorMsg = step1Err;
					renderAll();
					return;
				}
			}
			if (doWifi) {
				if (!state.ssid5.trim() || (!state.merged && !state.ssid24.trim())) {
					state.errorMsg = '請輸入 Wi-Fi 名稱';
					renderAll();
					return;
				}
				if (state.wifiKey.length < 8 || state.wifiKey.length > 63) {
					state.errorMsg = 'Wi-Fi 密碼長度需為 8–63 字元';
					renderAll();
					return;
				}
			}
			if (doAdmin && state.adminMode === 'custom') {
				if (state.adminPass1.length < 4) {
					state.errorMsg = '管理密碼長度至少需 4 碼';
					renderAll();
					return;
				}
				if (state.adminPass1 !== state.adminPass2) {
					state.errorMsg = '兩次輸入的管理密碼不一致';
					renderAll();
					return;
				}
			}

			state.screen = 'applying';
			renderAll();

			callApply(
				doWan, state.opMode, state.wanProto, state.pppoeUser.trim(), state.pppoePass,
				state.staticIp.trim(), state.staticMask.trim(), state.staticGw.trim(), state.staticDns.trim(),
				state.apIpMode, state.apIp.trim(), state.apMask.trim(), state.apGw.trim(),
				state.repRadio, state.repSsid.trim(), state.repEnc, state.repKey,
				doWifi, state.merged, state.ssid5.trim(), state.ssid24.trim(), state.wifiKey,
				state.avoidDfs, state.ftEnabled, state.accurateTraffic,
				doAdmin, state.adminMode, state.adminPass1, true
			).then(function(res) {
				if (!res || res.ok === false) {
					state.errorMsg = (res && res.error) ? res.error : '套用設定失敗';
					state.screen = returnScreen;
					renderAll();
					return;
				}
				if (res.admin_changed || doAdmin) {
					st.has_password = true;
					dismissNoPasswordBanner();
				}
				if (doWan) {
					/* For AP / Repeater mode, network restart changes LAN IP so wait briefly then show result */
					if (state.opMode === 'ap' || state.opMode === 'repeater') {
						window.setTimeout(function() {
							callVerifyWan().then(function(v) {
								state.verifyInfo = v || {};
								state.screen = 'result_ok';
								renderAll();
							}).catch(function() {
								state.verifyInfo = { op_mode: state.opMode, up: false };
								state.screen = 'result_ok';
								renderAll();
							});
						}, 3500);
						return;
					}
					var tries = 0;
					var poll = function() {
						tries++;
						callVerifyWan().then(function(v) {
							state.verifyInfo = v || {};
							if (v && v.up) {
								state.screen = 'result_ok';
								renderAll();
							} else if (v && v.auth_failed) {
								state.screen = 'result_err';
								renderAll();
							} else if (tries < 6) {
								window.setTimeout(poll, 2000);
							} else {
								state.screen = 'result_ok';
								renderAll();
							}
						}).catch(function() {
							state.screen = 'result_ok';
							renderAll();
						});
					};
					window.setTimeout(poll, 2500);
				} else {
					window.setTimeout(function() {
						state.screen = 'result_ok';
						renderAll();
					}, 1200);
				}
			}).catch(function(err) {
				var msg = (err && err.message) ? String(err.message) : '';
				var likelyDisconnect = doWifi || doAdmin || state.opMode !== 'router' || /network|fetch|timeout|abort|403|unauthorized/i.test(msg);
				if (likelyDisconnect) {
					if (doAdmin) {
						st.has_password = true;
						dismissNoPasswordBanner();
					}
					state.screen = 'result_ok';
					renderAll();
				} else {
					state.errorMsg = '套用設定發生錯誤：' + (msg || '請重試');
					state.screen = returnScreen;
					renderAll();
				}
			});
		}

		function doSkip() {
			callSkip().then(function() {
				document.body.classList.remove('qs-firstboot-locked');
				window.location.href = dashUrl;
			}).catch(function() {
				document.body.classList.remove('qs-firstboot-locked');
				window.location.href = dashUrl;
			});
		}

		function buildModalHeader() {
			var steps = [
				['wan', '1. 連線與模式'],
				['wifi', '2. Wi-Fi'],
				['admin', '3. 管理密碼'],
				['result_ok', '4. 完成']
			];
			var order = { wan: 0, wifi: 1, admin: 2, applying: 3, result_ok: 3, result_err: 3 };
			var curIdx = (order[state.screen] !== undefined) ? order[state.screen] : 0;

			var pills = steps.map(function(s, idx) {
				var active = (idx === curIdx);
				var done = (idx < curIdx) && state.screen !== 'applying' && state.screen !== 'result_ok';
				if (done) {
					return E('button', {
						'type': 'button',
						'class': 'qs-pill-btn',
						'click': function() { state.errorMsg = ''; state.screen = s[0]; renderAll(); }
					}, [s[1]]);
				}
				return E('span', {
					'class': 'qs-pill-btn' + (active ? ' is-active' : ' is-disabled')
				}, [s[1]]);
			});

			return E('div', { 'class': 'qs-modal-head' }, [
				E('div', { 'class': 'qs-modal-brand' }, [
					E('span', { 'class': 'qs-modal-brand-ico' }, [svgIcon(ICON_PATHS.zap, 13)]),
					E('span', {}, ['首次開箱設定'])
				]),
				E('div', { 'class': 'qs-pill-group' }, pills)
			]);
		}

		function buildModalEscape() {
			if (state.screen === 'result_ok' || state.screen === 'applying')
				return E('div', {});
			if (state.confirmSkip) {
				return E('div', { 'class': 'qs-card qs-escape-card', 'style': 'padding:16px 18px' }, [
					E('div', { 'style': 'display:flex;align-items:center;gap:8px;font-weight:600;font-size:13.5px;margin-bottom:6px' }, [
						svgIcon(ICON_PATHS.alert, 16), '確定要略過首次設定嗎？'
					]),
					E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);line-height:1.55;margin-bottom:12px' }, [
						'略過後將直接進入完整後台；請留意目前 Wi-Fi 可能尚未加密，且管理員尚未設定密碼。'
					]),
					E('div', { 'style': 'display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap' }, [
						E('button', { 'type': 'button', 'class': 'qs-btn-primary', 'click': function() { state.confirmSkip = false; renderAll(); } }, ['返回繼續設定']),
						E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': doSkip }, ['仍要略過並進入後台'])
					])
				]);
			}
			return E('div', { 'class': 'qs-escape-wrap' }, [
				E('button', {
					'type': 'button',
					'class': 'qs-escape-link',
					'click': function() { state.confirmSkip = true; renderAll(); }
				}, ['進階使用者略過首次引導'])
			]);
		}

		function buildTopbar() {
			var steps = [
				['home', '首頁'],
				['wan', '連線與模式'],
				['wifi', 'Wi-Fi'],
				['admin', '管理密碼'],
				['result_ok', '完成']
			];
			var cur = (state.screen === 'applying' || state.screen === 'result_err') ? 'result_ok' : state.screen;
			var group = E('div', { 'class': 'qs-pill-group' }, steps.map(function(s) {
				return E('button', {
					'type': 'button',
					'class': 'qs-pill-btn' + (s[0] === cur ? ' is-active' : ''),
					'click': function() {
						state.errorMsg = '';
						state.screen = s[0];
						if (s[0] === 'wan' && state.opMode === 'router' && !state.detectInfo && !state.detecting) doDetectWan();
						else if (s[0] === 'wan' && state.opMode === 'repeater' && !state.scanResults && !state.scanningWifi) doScanWifi();
						else renderAll();
					}
				}, [s[1]]);
			}));

			return E('div', { 'class': 'qs-topbar' }, [group]);
		}

		function buildHome() {
			var statusBadge;
			if (state.opMode === 'ap') {
				statusBadge = E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), '有線 AP 模式']);
			} else if (state.opMode === 'repeater') {
				statusBadge = rep.wwan_up
					? E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), '無線中繼 · 已連線'])
					: E('span', { 'class': 'qs-badge-warn' }, [E('span', { 'class': 'qs-dot' }), '無線中繼 · 等待上游']);
			} else {
				statusBadge = wan.up
					? E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), protoLabel(wan.proto) + ' · 已連線'])
					: E('span', { 'class': 'qs-badge-warn' }, [E('span', { 'class': 'qs-dot' }), '尚未連線上網']);
			}

			return E('div', { 'class': 'qs-card' }, [
				E('div', { 'class': 'qs-head' }, [
					E('div', {}, [
						E('h2', { 'class': 'qs-title' }, [svgIcon(ICON_PATHS.zap, 18), '快速設定']),
						E('p', { 'class': 'qs-sub' }, ['首次使用建議依序完成 3 項設定，日後也可隨時切換運作模式或修改單一項目。'])
					]),
					statusBadge
				]),
				E('div', { 'class': 'qs-grid-3' }, [
					E('button', {
						'type': 'button',
						'class': 'qs-choice-card',
						'click': function() {
							state.screen = 'wan';
							if (state.opMode === 'router' && !state.detectInfo) doDetectWan();
							else if (state.opMode === 'repeater' && !state.scanResults) doScanWifi();
							else renderAll();
						}
					}, [
						E('div', {}, [
							E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px' }, [
								E('span', { 'class': 'qs-icon-circle' }, [svgIcon(ICON_PATHS.globe, 16)]),
								E('span', { 'class': 'qs-tag' }, ['步驟 1'])
							]),
							E('div', { 'style': 'font-weight:600;font-size:14.5px;margin-bottom:8px' }, ['連線與運作模式']),
							E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:5px' }, [
								E('span', { 'class': 'qs-tag' }, ['主路由器']),
								E('span', { 'class': 'qs-tag' }, ['有線 AP']),
								E('span', { 'class': 'qs-tag' }, ['無線中繼'])
							])
						]),
						E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, ['設定寬頻撥號、動態／靜態 IP，或切換有線 AP／同網段無線中繼。'])
					]),
					E('button', {
						'type': 'button',
						'class': 'qs-choice-card',
						'click': function() { state.screen = 'wifi'; renderAll(); }
					}, [
						E('div', {}, [
							E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px' }, [
								E('span', { 'class': 'qs-icon-circle' }, [svgIcon(ICON_PATHS.wifi, 16)]),
								E('span', { 'class': 'qs-tag' }, ['步驟 2'])
							]),
							E('div', { 'style': 'font-weight:600;font-size:14.5px;margin-bottom:8px' }, ['Wi-Fi 設定']),
							E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:5px' }, [
								E('span', { 'class': 'qs-tag' }, ['2.4G / 5G']),
								E('span', { 'class': 'qs-tag' }, ['WPA2/WPA3'])
							])
						]),
						E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, ['快速設定無線網路名稱、密碼、雙頻合一與無縫漫遊。'])
					]),
					E('button', {
						'type': 'button',
						'class': 'qs-choice-card',
						'click': function() { state.screen = 'admin'; renderAll(); }
					}, [
						E('div', {}, [
							E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px' }, [
								E('span', { 'class': 'qs-icon-circle' }, [svgIcon(ICON_PATHS.lock, 16)]),
								E('span', { 'class': 'qs-tag' }, ['步驟 3'])
							]),
							E('div', { 'style': 'font-weight:600;font-size:14.5px;margin-bottom:8px' }, ['管理密碼設定']),
							E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:5px' }, [
								E('span', { 'class': 'qs-tag' }, ['root']),
								E('span', { 'class': 'qs-tag' }, ['後台密碼'])
							])
						]),
						E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, ['設定或修改路由器後台登入密碼。'])
					])
				]),
				E('div', { 'class': 'qs-foot' }, [
					E('span', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, [
						'目前模式：', E('strong', { 'style': 'color:var(--mf-ink,#1f2328)' }, [modeSummaryLabel()]),
						' · Wi-Fi：', E('strong', { 'style': 'color:var(--mf-ink,#1f2328)' }, [state.ssid5])
					]),
					E('div', { 'style': 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' }, [
						E('a', {
							'href': L.url('admin/network/meshsetup'),
							'class': 'qs-btn-ghost',
							'style': 'text-decoration:none'
						}, ['當 Mesh 副機一鍵配對']),
						E('button', {
							'type': 'button',
							'class': 'qs-btn-primary',
							'click': function() {
								state.screen = 'wan';
								if (state.opMode === 'router' && !state.detectInfo) doDetectWan();
								else if (state.opMode === 'repeater' && !state.scanResults) doScanWifi();
								else renderAll();
							}
						}, ['開始一步步設定 →'])
					])
				])
			]);
		}

		function buildWan() {
			var bodyChildren = [];

			/* Top Operating Mode Switcher (Option A) */
			var modeDefs = [
				['router', '路由器模式', '接數據機／社區網路，當主機使用', ICON_PATHS.globe],
				['ap', '有線 AP 模式', '接主路由器網路線，擴充 Wi-Fi 與網孔', ICON_PATHS.cable],
				['repeater', '無線中繼模式', '無線連主路由器，同網段橋接延伸', ICON_PATHS.radio]
			];
			bodyChildren.push(E('div', { 'class': 'qs-mode-bar' }, modeDefs.map(function(m) {
				var active = (state.opMode === m[0]);
				return E('button', {
					'type': 'button',
					'class': 'qs-mode-tab' + (active ? ' is-active' : ''),
					'click': function() {
						state.opMode = m[0];
						state.touchedWan = true;
						state.errorMsg = '';
						if (m[0] === 'repeater' && !state.scanResults && !state.scanningWifi) {
							doScanWifi();
						} else if (m[0] === 'router' && !state.detectInfo && !state.detecting) {
							doDetectWan();
						} else {
							renderAll();
						}
					}
				}, [
					E('div', { 'class': 'qs-mode-tab-title' }, [svgIcon(m[3], 14), m[1]]),
					E('div', { 'class': 'qs-mode-tab-sub' }, [m[2]])
				]);
			})));

			var headRight = [];

			if (state.opMode === 'router') {
				var d = state.detectInfo;
				var badge;
				if (state.detecting) {
					badge = E('span', { 'class': 'qs-tag' }, ['正在偵測外網線路…']);
				} else if (d && !d.carrier) {
					badge = E('span', { 'class': 'qs-badge-warn' }, [E('span', { 'class': 'qs-dot' }), 'WAN 未插入網路線']);
				} else if (d && d.result === 'pppoe') {
					badge = E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), '自動偵測：PPPoE 撥號' + (d.both ? '（亦支援動態 IP）' : '')]);
				} else if (d && d.result === 'dhcp') {
					badge = E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), '自動偵測：動態 IP']);
				} else {
					badge = E('span', { 'class': 'qs-tag' }, ['請選擇上網方式']);
				}
				headRight.push(badge);
				headRight.push(E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': doDetectWan }, [svgIcon(ICON_PATHS.refresh, 13), '重測']));

				if (!state.detecting && d && !d.carrier) {
					bodyChildren.push(E('div', { 'class': 'qs-subcard', 'style': 'margin-bottom:14px' }, [
						E('div', { 'style': 'display:flex;align-items:center;gap:8px;font-weight:600;margin-bottom:6px' }, [
							svgIcon(ICON_PATHS.alert, 16), '尚未偵測到外網網路線'
						]),
						E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);line-height:1.6' }, [
							'還沒插數據機網路線也沒關係：你可以先選「動態 IP（插線即連）」或預先填好寬頻帳密，直接往下一步設定 Wi-Fi 與管理密碼。'
						])
					]));
				}

				bodyChildren.push(E('div', { 'class': 'qs-pill-group', 'style': 'margin-bottom:16px' }, [
					['pppoe', 'PPPoE 撥號'],
					['dhcp', '動態 IP'],
					['static', '靜態 IP']
				].map(function(p) {
					return E('button', {
						'type': 'button',
						'class': 'qs-pill-btn' + (state.wanProto === p[0] ? ' is-active' : ''),
						'click': function() { state.wanProto = p[0]; state.errorMsg = ''; state.touchedWan = true; renderAll(); }
					}, [p[1]]);
				})));

				if (state.wanProto === 'pppoe') {
					bodyChildren.push(E('div', { 'class': 'qs-field' }, [
						E('label', { 'class': 'qs-label' }, ['寬頻帳號']),
						E('input', {
							'class': 'qs-input',
							'type': 'text',
							'placeholder': '例：12345678@hinet.net',
							'value': state.pppoeUser,
							'input': function(ev) { state.pppoeUser = ev.target.value; state.touchedWan = true; }
						})
					]));
					bodyChildren.push(E('div', { 'class': 'qs-field' }, [
						E('label', { 'class': 'qs-label' }, ['寬頻密碼']),
						E('div', { 'class': 'qs-input-wrap' }, [
							E('input', {
								'class': 'qs-input',
								'style': 'padding-right:54px',
								'type': state.showPppPass ? 'text' : 'password',
								'placeholder': '請輸入寬頻密碼',
								'value': state.pppoePass,
								'input': function(ev) { state.pppoePass = ev.target.value; state.touchedWan = true; }
							}),
							E('button', {
								'type': 'button',
								'class': 'qs-input-eye',
								'click': function() { state.showPppPass = !state.showPppPass; renderAll(); }
							}, [state.showPppPass ? '隱藏' : '顯示'])
						])
					]));
				} else if (state.wanProto === 'dhcp') {
					bodyChildren.push(E('div', { 'class': 'qs-subcard' }, [
						E('div', { 'style': 'font-weight:600;font-size:13.5px;margin-bottom:4px' }, ['自動取得 IP（DHCP）']),
						E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, ['不需要填寫帳號或密碼，路由器會自動取得 IP 並預設使用 1.1.1.1 / 8.8.8.8 DNS 上網。'])
					]));
				} else {
					bodyChildren.push(E('div', { 'class': 'qs-grid-2' }, [
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['IP 位址']),
							E('input', { 'class': 'qs-input', 'value': state.staticIp, 'placeholder': '例：192.168.100.2', 'input': function(ev) { state.staticIp = ev.target.value; state.touchedWan = true; } })
						]),
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['子網路遮罩']),
							E('input', { 'class': 'qs-input', 'value': state.staticMask, 'input': function(ev) { state.staticMask = ev.target.value; state.touchedWan = true; } })
						]),
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['預設閘道']),
							E('input', { 'class': 'qs-input', 'value': state.staticGw, 'placeholder': '例：192.168.100.1', 'input': function(ev) { state.staticGw = ev.target.value; state.touchedWan = true; } })
						]),
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['DNS 伺服器（選填）']),
							E('input', { 'class': 'qs-input', 'value': state.staticDns, 'input': function(ev) { state.staticDns = ev.target.value; state.touchedWan = true; } })
						])
					]));
				}

			} else if (state.opMode === 'ap') {
				headRight.push(E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), '4 孔皆為 LAN · 零雙重 NAT']));

				bodyChildren.push(E('div', { 'class': 'qs-subcard', 'style': 'margin-bottom:14px' }, [
					E('div', { 'style': 'font-weight:600;font-size:13.5px;margin-bottom:4px' }, ['有線 AP 副機模式（Dumb AP）']),
					E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);line-height:1.6' }, [
						'把主路由器的網路線插進本機任一網路孔即可（WAN 孔會自動併入 LAN）。本機將關閉 DHCP 與撥號，完全由主路由器統一派發同網段 IP。'
					])
				]));

				bodyChildren.push(E('div', { 'class': 'qs-pill-group', 'style': 'margin-bottom:14px' }, [
					['dhcp', '自動取得管理 IP（推薦）'],
					['static', '指定固定管理 IP']
				].map(function(opt) {
					return E('button', {
						'type': 'button',
						'class': 'qs-pill-btn' + (state.apIpMode === opt[0] ? ' is-active' : ''),
						'click': function() { state.apIpMode = opt[0]; state.errorMsg = ''; state.touchedWan = true; renderAll(); }
					}, [opt[1]]);
				})));

				if (state.apIpMode === 'dhcp') {
					bodyChildren.push(E('div', { 'class': 'qs-subcard', 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);line-height:1.6' }, [
						'套用後本機將由主路由器自動配發 IP；日後可直接開 ',
						E('strong', { 'style': 'color:var(--mf-ink,#1f2328)' }, ['http://' + (st.hostname || 'ImmortalWrt') + '.local']),
						' 或至主路由器裝置清單檢視本機新 IP 進入後台。'
					]));
				} else {
					bodyChildren.push(E('div', { 'class': 'qs-grid-2' }, [
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['本機固定管理 IP（需與主路由同網段）']),
							E('input', { 'class': 'qs-input', 'value': state.apIp, 'placeholder': '例：192.168.8.2', 'input': function(ev) { state.apIp = ev.target.value; state.touchedWan = true; } })
						]),
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['子網路遮罩']),
							E('input', { 'class': 'qs-input', 'value': state.apMask, 'input': function(ev) { state.apMask = ev.target.value; state.touchedWan = true; } })
						]),
						E('div', { 'class': 'qs-field' }, [
							E('label', { 'class': 'qs-label' }, ['主路由器 IP（閘道）']),
							E('input', { 'class': 'qs-input', 'value': state.apGw, 'placeholder': '例：192.168.8.1', 'input': function(ev) { state.apGw = ev.target.value; state.touchedWan = true; } })
						])
					]));
				}

			} else {
				/* Same-subnet relayd Wireless Repeater */
				headRight.push(E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), '同網段 relayd 橋接']));
				headRight.push(E('button', {
					'type': 'button',
					'class': 'qs-btn-ghost',
					'disabled': state.scanningWifi ? 'disabled' : null,
					'click': doScanWifi
				}, [svgIcon(ICON_PATHS.refresh, 13), state.scanningWifi ? '掃描中…' : '掃描 Wi-Fi']));

				bodyChildren.push(E('div', { 'class': 'qs-subcard', 'style': 'margin-bottom:14px' }, [
					E('div', { 'style': 'font-weight:600;font-size:13.5px;margin-bottom:4px' }, ['同網段無線中繼模式（relayd）']),
					E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);line-height:1.6' }, [
						'選擇上方掃描到的主路由器 Wi-Fi 並輸入密碼（相容各品牌主機）。若上游也是 OpenWrt，另可到左側「網路 → 無線 Mesh」貼上配對碼一鍵組原生 802.11s Mesh。'
					])
				]));

				if (state.scanningWifi) {
					bodyChildren.push(E('div', { 'class': 'qs-subcard', 'style': 'text-align:center;font-size:12.5px;color:var(--mf-muted,#6e7781);margin-bottom:14px' }, [
						'正在掃描附近的 5G / 2.4G 無線網路…'
					]));
				} else if (state.scanResults && state.scanResults.length) {
					bodyChildren.push(E('div', { 'class': 'qs-scan-list' }, state.scanResults.map(function(net) {
						var selected = (state.repSsid === net.ssid && state.repRadio === net.radio);
						return E('button', {
							'type': 'button',
							'class': 'qs-scan-item' + (selected ? ' is-selected' : ''),
							'click': function() {
								state.repSsid = net.ssid;
								state.repRadio = net.radio;
								state.repEnc = net.encryption || 'sae-mixed';
								if (net.open) state.repKey = '';
								state.touchedWan = true;
								state.errorMsg = '';
								renderAll();
							}
						}, [
							E('div', { 'class': 'qs-scan-left' }, [
								svgIcon(net.open ? ICON_PATHS.wifi : ICON_PATHS.lock, 14),
								E('span', { 'class': 'qs-scan-ssid' }, [net.ssid]),
								E('span', { 'class': 'qs-tag' }, [net.band === '5g' ? '5G' : '2.4G'])
							]),
							E('div', { 'class': 'qs-scan-right' }, [
								E('span', {}, ['Ch ' + net.channel]),
								E('span', { 'style': 'font-family:monospace' }, [net.signal + ' dBm'])
							])
						]);
					})));
				} else if (state.scanErr) {
					bodyChildren.push(E('div', { 'class': 'qs-subcard', 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);margin-bottom:14px' }, [state.scanErr]));
				}

				bodyChildren.push(E('div', { 'class': 'qs-grid-2' }, [
					E('div', { 'class': 'qs-field' }, [
						E('label', { 'class': 'qs-label' }, ['上游 Wi-Fi 名稱（SSID）']),
						E('input', {
							'class': 'qs-input',
							'type': 'text',
							'placeholder': '點選上方清單或手動輸入',
							'value': state.repSsid,
							'input': function(ev) { state.repSsid = ev.target.value; state.touchedWan = true; }
						})
					]),
					E('div', { 'class': 'qs-field' }, [
						E('label', { 'class': 'qs-label' }, ['上游頻段']),
						E('div', { 'class': 'qs-pill-group' }, [
							[wifi.r5 || 'radio1', '5G 上游'],
							[wifi.r24 || 'radio0', '2.4G 上游']
						].map(function(rb) {
							return E('button', {
								'type': 'button',
								'class': 'qs-pill-btn' + (state.repRadio === rb[0] ? ' is-active' : ''),
								'click': function() { state.repRadio = rb[0]; state.touchedWan = true; renderAll(); }
							}, [rb[1]]);
						}))
					])
				]));

				bodyChildren.push(E('div', { 'class': 'qs-field' }, [
					E('label', { 'class': 'qs-label' }, ['上游加密方式（點選掃描結果會自動帶入）']),
					E('div', { 'class': 'qs-pill-group' }, [
						['sae-mixed', 'WPA2 / WPA3'],
						['psk2', 'WPA2'],
						['sae', '僅 WPA3'],
						['none', '無加密']
					].map(function(ec) {
						return E('button', {
							'type': 'button',
							'class': 'qs-pill-btn' + (state.repEnc === ec[0] ? ' is-active' : ''),
							'click': function() {
								state.repEnc = ec[0];
								if (ec[0] === 'none') state.repKey = '';
								state.touchedWan = true;
								state.errorMsg = '';
								renderAll();
							}
						}, [ec[1]]);
					}))
				]));

				if (state.repEnc !== 'none') {
					bodyChildren.push(E('div', { 'class': 'qs-field' }, [
						E('label', { 'class': 'qs-label' }, ['上游 Wi-Fi 密碼']),
						E('div', { 'class': 'qs-input-wrap' }, [
							E('input', {
								'class': 'qs-input',
								'style': 'padding-right:54px',
								'type': state.showRepPass ? 'text' : 'password',
								'placeholder': '請輸入主路由器的 Wi-Fi 密碼',
								'value': state.repKey,
								'input': function(ev) { state.repKey = ev.target.value; state.touchedWan = true; }
							}),
							E('button', {
								'type': 'button',
								'class': 'qs-input-eye',
								'click': function() { state.showRepPass = !state.showRepPass; renderAll(); }
							}, [state.showRepPass ? '隱藏' : '顯示'])
						])
					]));
				}
			}

			if (state.errorMsg) bodyChildren.push(E('div', { 'class': 'qs-err-box' }, [state.errorMsg]));

			return E('div', { 'class': 'qs-card' }, [
				E('div', { 'class': 'qs-head' }, [
					E('h2', { 'class': 'qs-title' }, [svgIcon(ICON_PATHS.globe, 18), '連線與運作模式']),
					E('div', { 'class': 'qs-actions' }, headRight)
				]),
				E('div', {}, bodyChildren),
				E('div', { 'class': 'qs-foot' }, [
					state.firstBoot
						? E('span', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, ['步驟 1 / 3'])
						: E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': function() { state.errorMsg = ''; state.screen = 'home'; renderAll(); } }, ['← 返回首頁']),
					E('div', { 'class': 'qs-actions' }, [
						state.firstBoot ? E('span', {}) : E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': function() { state.touchedWan = true; doApply({ wan: true, wifi: false, admin: false }); } }, ['僅套用此模式']),
						E('button', {
							'type': 'button',
							'class': 'qs-btn-primary',
							'click': function() {
								state.errorMsg = '';
								var err = validateStep1();
								if (err) {
									state.errorMsg = err;
									renderAll();
									return;
								}
								state.touchedWan = true;
								state.screen = 'wifi';
								renderAll();
							}
						}, ['下一步：Wi-Fi 設定 →'])
					])
				])
			]);
		}

		function buildWifi() {
			var fields = [];

			if (state.opMode === 'ap' || state.opMode === 'repeater') {
				fields.push(E('div', { 'class': 'qs-subcard', 'style': 'margin-bottom:14px;font-size:12.5px;color:var(--mf-muted,#6e7781);line-height:1.55' }, [
					state.opMode === 'ap'
						? '提示：若想與主路由器無縫漫遊，可將下方 Wi-Fi 名稱與密碼設為與主機相同，並在下方「進階選項」勾選 802.11r 無縫漫遊。'
						: '提示：下方設定的是這台中繼器對外發射的 Wi-Fi 名稱與密碼（可與上游主機相同，或取獨立名稱方便區分房間訊號）。'
				]));
			}

			fields.push(E('div', { 'class': 'qs-field' }, [
				E('div', { 'class': 'qs-field-head' }, [
					E('label', { 'class': 'qs-label' }, [state.merged ? 'Wi-Fi 名稱' : '5 GHz Wi-Fi 名稱（高速推薦）']),
					E('button', {
						'type': 'button',
						'class': 'qs-btn-ghost',
						'style': 'padding:4px 10px;font-size:12px',
						'click': function() {
							state.teaIdx = (state.teaIdx + 1) % TEA_NAMES.length;
							var base = TEA_NAMES[state.teaIdx];
							state.ssid5 = base;
							state.ssid24 = base + '-2.4G';
							state.touchedWifi = true;
							renderAll();
						}
					}, [svgIcon(ICON_PATHS.refresh, 12), '換個名稱'])
				]),
				E('input', {
					'class': 'qs-input',
					'value': state.ssid5,
					'input': function(ev) { state.ssid5 = ev.target.value; state.touchedWifi = true; }
				})
			]));

			if (!state.merged) {
				fields.push(E('div', { 'class': 'qs-field' }, [
					E('label', { 'class': 'qs-label' }, ['2.4 GHz Wi-Fi 名稱（穿牆／智慧家電）']),
					E('input', {
						'class': 'qs-input',
						'value': state.ssid24,
						'input': function(ev) { state.ssid24 = ev.target.value; state.touchedWifi = true; }
					})
				]));
			}

			fields.push(E('div', { 'class': 'qs-field' }, [
				E('label', { 'class': 'qs-label' }, ['Wi-Fi 密碼（至少 8 碼，預設 WPA2/WPA3 混合加密）']),
				E('div', { 'class': 'qs-input-wrap' }, [
					E('input', {
						'class': 'qs-input',
						'style': 'padding-right:54px',
						'type': state.showWifiPass ? 'text' : 'password',
						'placeholder': '請輸入至少 8 碼無線密碼',
						'value': state.wifiKey,
						'input': function(ev) { state.wifiKey = ev.target.value; state.touchedWifi = true; }
					}),
					E('button', {
						'type': 'button',
						'class': 'qs-input-eye',
						'click': function() { state.showWifiPass = !state.showWifiPass; renderAll(); }
					}, [state.showWifiPass ? '隱藏' : '顯示'])
				])
			]));

			fields.push(E('div', {}, [
				E('button', {
					'type': 'button',
					'class': 'qs-adv-toggle',
					'click': function() { state.showAdvanced = !state.showAdvanced; renderAll(); }
				}, [state.showAdvanced ? '▾ 收合進階選項' : '▸ 進階選項（一般使用者免調整）'])
			]));

			if (state.showAdvanced) {
				fields.push(E('div', { 'class': 'qs-subcard', 'style': 'margin-top:8px;padding:6px 14px' }, [
					E('label', { 'class': 'qs-check-row' }, [
						E('span', {}, ['5G 頻道避開 DFS 雷達（開機免等 60 秒）']),
						E('input', { 'type': 'checkbox', 'checked': state.avoidDfs ? 'checked' : null, 'change': function(ev) { state.avoidDfs = ev.target.checked; state.touchedWifi = true; } })
					]),
					E('label', { 'class': 'qs-check-row' }, [
						E('span', {}, ['開啟 802.11r 無縫漫遊（方便日後擴充有線副機）']),
						E('input', { 'type': 'checkbox', 'checked': state.ftEnabled ? 'checked' : null, 'change': function(ev) { state.ftEnabled = ev.target.checked; state.touchedWifi = true; } })
					]),
					E('label', { 'class': 'qs-check-row' }, [
						E('span', {}, ['精準流量統計模式（關閉 MediaTek 硬體卸載防溢位）']),
						E('input', { 'type': 'checkbox', 'checked': state.accurateTraffic ? 'checked' : null, 'change': function(ev) { state.accurateTraffic = ev.target.checked; state.touchedWifi = true; } })
					])
				]));
			}

			if (state.errorMsg) fields.push(E('div', { 'class': 'qs-err-box' }, [state.errorMsg]));

			return E('div', { 'class': 'qs-card' }, [
				E('div', { 'class': 'qs-head' }, [
					E('h2', { 'class': 'qs-title' }, [svgIcon(ICON_PATHS.wifi, 18), 'Wi-Fi 設定']),
					E('div', { 'class': 'qs-pill-group' }, [
						E('button', { 'type': 'button', 'class': 'qs-pill-btn' + (state.merged ? ' is-active' : ''), 'click': function() { state.merged = true; state.touchedWifi = true; renderAll(); } }, ['雙頻合一']),
						E('button', { 'type': 'button', 'class': 'qs-pill-btn' + (!state.merged ? ' is-active' : ''), 'click': function() { state.merged = false; state.touchedWifi = true; renderAll(); } }, ['2.4G / 5G 分開'])
					])
				]),
				E('div', {}, fields),
				E('div', { 'class': 'qs-foot' }, [
					E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': function() { state.errorMsg = ''; state.screen = 'wan'; renderAll(); } }, ['← 上一步']),
					E('div', { 'class': 'qs-actions' }, [
						state.firstBoot ? E('span', {}) : E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': function() { state.touchedWifi = true; doApply({ wan: false, wifi: true, admin: false }); } }, ['僅套用 Wi-Fi']),
						E('button', {
							'type': 'button',
							'class': 'qs-btn-primary',
							'click': function() {
								state.errorMsg = '';
								if (!state.ssid5.trim() || (!state.merged && !state.ssid24.trim())) {
									state.errorMsg = '請輸入 Wi-Fi 名稱';
									renderAll();
									return;
								}
								if (state.firstBoot && (state.wifiKey.length < 8 || state.wifiKey.length > 63)) {
									state.errorMsg = '請先設定至少 8 碼的 Wi-Fi 密碼以保護無線網路';
									renderAll();
									return;
								}
								state.touchedWifi = true;
								state.screen = 'admin';
								renderAll();
							}
						}, ['下一步：管理密碼 →'])
					])
				])
			]);
		}

		function buildAdmin() {
			var body = [];
			if (!state.firstBoot && st.has_password) {
				var modes = [
					['keep', '維持原密碼'],
					['custom', '自訂密碼']
				];
				body.push(E('div', { 'class': 'qs-pill-group', 'style': 'margin-bottom:16px' }, modes.map(function(m) {
					return E('button', {
						'type': 'button',
						'class': 'qs-pill-btn' + (state.adminMode === m[0] ? ' is-active' : ''),
						'click': function() { state.adminMode = m[0]; state.errorMsg = ''; renderAll(); }
					}, [m[1]]);
				})));
			} else if (state.firstBoot) {
				body.push(E('div', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781);margin-bottom:14px;line-height:1.55' }, [
					'最後一步！請替路由器後台設定一組管理密碼，完成後將套用全部設定並解鎖主畫面。'
				]));
			}

			if (state.adminMode === 'keep') {
				body.push(E('div', { 'class': 'qs-subcard', 'style': 'font-size:13px;color:var(--mf-muted,#6e7781)' }, ['維持目前的路由器管理密碼不變。']));
			} else {
				body.push(E('div', { 'class': 'qs-field' }, [
					E('label', { 'class': 'qs-label' }, ['新的管理密碼（建議至少 8 碼）']),
					E('div', { 'class': 'qs-input-wrap' }, [
						E('input', {
							'class': 'qs-input',
							'style': 'padding-right:54px',
							'type': state.showAdminPass ? 'text' : 'password',
							'placeholder': '請輸入新密碼',
							'value': state.adminPass1,
							'input': function(ev) { state.adminPass1 = ev.target.value; state.touchedAdmin = true; }
						}),
						E('button', {
							'type': 'button',
							'class': 'qs-input-eye',
							'click': function() { state.showAdminPass = !state.showAdminPass; renderAll(); }
						}, [state.showAdminPass ? '隱藏' : '顯示'])
					])
				]));
				body.push(E('div', { 'class': 'qs-field' }, [
					E('label', { 'class': 'qs-label' }, ['再次輸入管理密碼']),
					E('input', {
						'class': 'qs-input',
						'type': state.showAdminPass ? 'text' : 'password',
						'placeholder': '請再次輸入確認',
						'value': state.adminPass2,
						'input': function(ev) { state.adminPass2 = ev.target.value; state.touchedAdmin = true; }
					})
				]));
			}

			if (state.errorMsg) body.push(E('div', { 'class': 'qs-err-box' }, [state.errorMsg]));

			return E('div', { 'class': 'qs-card' }, [
				E('div', { 'class': 'qs-head' }, [
					E('h2', { 'class': 'qs-title' }, [svgIcon(ICON_PATHS.lock, 18), '管理密碼設定']),
					E('span', { 'class': 'qs-tag' }, ['管理帳號：root'])
				]),
				E('div', {}, body),
				E('div', { 'class': 'qs-foot' }, [
					E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': function() { state.errorMsg = ''; state.screen = 'wifi'; renderAll(); } }, ['← 上一步']),
					E('button', {
						'type': 'button',
						'class': 'qs-btn-primary',
						'click': function() {
							doApply({
								wan: state.firstBoot ? true : state.touchedWan,
								wifi: state.firstBoot ? true : state.touchedWifi,
								admin: state.firstBoot ? true : (state.adminMode !== 'keep')
							});
						}
					}, ['完成並套用設定 →'])
				])
			]);
		}

		function buildApplying() {
			var subMsg = '若更改了 Wi-Fi 名稱或密碼，請重新連接 ' + state.ssid5;
			if (state.opMode === 'ap')
				subMsg = '正在切換為有線 AP 模式並重啟網路，請將主路由器的網路線接入任一孔。';
			else if (state.opMode === 'repeater')
				subMsg = '正在連線至上游 Wi-Fi（' + state.repSsid + '）並啟動同網段 relayd 橋接…';

			return E('div', { 'class': 'qs-card qs-center' }, [
				E('div', { 'class': 'qs-icon-circle', 'style': 'margin:0 auto 12px' }, [svgIcon(ICON_PATHS.refresh, 18)]),
				E('div', { 'style': 'font-size:16px;font-weight:600;margin-bottom:6px' }, ['正在套用設定並驗證連線…']),
				E('div', { 'style': 'font-size:13px;color:var(--mf-muted,#6e7781)' }, [subMsg]),
				E('div', { 'class': 'qs-progress' }, [E('div', { 'class': 'qs-progress-bar' })])
			]);
		}

		function buildResultOk() {
			var adminLabel = state.adminMode === 'keep' ? '維持原密碼' : '已更新';
			var activeSsid = state.merged ? state.ssid5 : (state.qrBand === '24g' ? state.ssid24 : state.ssid5);
			var wifiStr = state.wifiKey
				? ('WIFI:T:WPA;S:' + escapeWifiField(activeSsid) + ';P:' + escapeWifiField(state.wifiKey) + ';;')
				: ('WIFI:T:nopass;S:' + escapeWifiField(activeSsid) + ';;');

			var localHost = 'http://' + (st.hostname || 'ImmortalWrt') + '.local';
			var mgmtUrl = 'http://' + (st.lan_ip || '192.168.1.1');
			var targetHomeUrl = dashUrl;
			if (state.opMode === 'ap') {
				if (state.apIpMode === 'static' && validIpv4(state.apIp)) {
					mgmtUrl = 'http://' + state.apIp.trim();
					targetHomeUrl = mgmtUrl + '/cgi-bin/luci/admin/dashboard';
				} else if (state.verifyInfo && state.verifyInfo.ip) {
					mgmtUrl = 'http://' + state.verifyInfo.ip + '（或 ' + localHost + '）';
					targetHomeUrl = 'http://' + state.verifyInfo.ip + '/cgi-bin/luci/admin/dashboard';
				} else {
					mgmtUrl = localHost + '（由主路由器派發 IP）';
					targetHomeUrl = localHost + '/cgi-bin/luci/admin/dashboard';
				}
			} else if (state.opMode === 'repeater') {
				if (state.verifyInfo && state.verifyInfo.ip) {
					mgmtUrl = 'http://' + state.verifyInfo.ip + '（或 ' + localHost + '）';
					targetHomeUrl = 'http://' + state.verifyInfo.ip + '/cgi-bin/luci/admin/dashboard';
				} else {
					mgmtUrl = localHost + '（緊急備援 192.168.99.1）';
					targetHomeUrl = localHost + '/cgi-bin/luci/admin/dashboard';
				}
			}

			var summaryRows = [
				E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, ['運作模式']), E('span', { 'class': 'qs-row-v' }, [modeSummaryLabel()])])
			];
			if (state.opMode === 'repeater' && state.repSsid) {
				summaryRows.push(E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, ['上游 Wi-Fi']), E('span', { 'class': 'qs-row-v' }, [state.repSsid])]));
			}
			summaryRows.push(
				E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, [state.merged ? 'Wi-Fi 名稱' : '5G / 2.4G Wi-Fi']), E('span', { 'class': 'qs-row-v' }, [state.merged ? state.ssid5 : (state.ssid5 + ' / ' + state.ssid24)])]),
				E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, ['Wi-Fi 密碼']), E('span', { 'class': 'qs-row-v' }, [state.wifiKey || '（未設定）'])]),
				E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, ['後台管理帳號']), E('span', { 'class': 'qs-row-v' }, ['root'])]),
				E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, ['後台管理密碼']), E('span', { 'class': 'qs-row-v' }, [adminLabel])]),
				E('div', { 'class': 'qs-row' }, [E('span', { 'class': 'qs-row-k' }, ['管理網址']), E('span', { 'class': 'qs-row-v' }, [mgmtUrl])])
			);

			var qrNodes = [];
			if (!state.merged) {
				qrNodes.push(E('div', { 'class': 'qs-pill-group' }, [
					E('button', { 'type': 'button', 'class': 'qs-pill-btn' + (state.qrBand === '5g' ? ' is-active' : ''), 'click': function() { state.qrBand = '5g'; renderAll(); } }, ['5G']),
					E('button', { 'type': 'button', 'class': 'qs-pill-btn' + (state.qrBand === '24g' ? ' is-active' : ''), 'click': function() { state.qrBand = '24g'; renderAll(); } }, ['2.4G'])
				]));
			}
			qrNodes.push(makeQrElement(wifiStr, 148));
			qrNodes.push(E('div', { 'style': 'text-align:center' }, [
				E('div', { 'style': 'font-size:12.5px;font-weight:600' }, ['掃碼連接 ' + activeSsid]),
				E('div', { 'style': 'font-size:12px;color:var(--mf-muted,#6e7781)' }, ['支援 iPhone / Android 相機'])
			]));

			return E('div', { 'class': 'qs-card' }, [
				E('div', { 'class': 'qs-head' }, [
					E('h2', { 'class': 'qs-title' }, [
						E('span', { 'class': 'qs-badge-ok', 'style': 'padding:4px' }, [svgIcon(ICON_PATHS.check, 15)]),
						'設定完成！'
					]),
					E('span', { 'class': 'qs-badge-ok' }, [E('span', { 'class': 'qs-dot' }), (state.verifyInfo && state.verifyInfo.up) ? '已連上網際網路' : '設定已套用'])
				]),
				E('div', { 'class': 'qs-subcard qs-summary-grid' }, [
					E('div', { 'class': 'qs-rows' }, summaryRows),
					E('div', { 'class': 'qs-qr-col' }, qrNodes)
				]),
				E('div', { 'class': 'qs-foot' }, [
					state.firstBoot
						? E('span', { 'style': 'font-size:12.5px;color:var(--mf-muted,#6e7781)' }, ['已自動關閉開箱彈窗並解鎖完整後台'])
						: E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': function() { state.screen = 'home'; renderAll(); } }, ['回到快速設定']),
					E('button', { 'type': 'button', 'class': 'qs-btn-primary', 'click': function() { document.body.classList.remove('qs-firstboot-locked'); window.location.href = targetHomeUrl; } }, ['完成，進入主畫面 →'])
				])
			]);
		}

		function buildResultErr() {
			return E('div', { 'class': 'qs-card' }, [
				E('div', { 'class': 'qs-head' }, [
					E('h2', { 'class': 'qs-title' }, [svgIcon(ICON_PATHS.alert, 18), '寬頻撥號驗證失敗']),
					E('span', { 'class': 'qs-badge-err' }, [E('span', { 'class': 'qs-dot' }), '帳密可能有誤'])
				]),
				E('div', { 'class': 'qs-subcard', 'style': 'font-size:13px;color:var(--mf-muted,#6e7781);line-height:1.6' }, [
					'路由器已連上社區或電信商機房，但寬頻帳號密碼驗證未通過。請核對帳單上的寬頻帳密後返回重新輸入。'
				]),
				E('div', { 'class': 'qs-foot' }, [
					E('button', { 'type': 'button', 'class': 'qs-btn-ghost', 'click': doSkip }, ['略過，進入主畫面']),
					E('button', { 'type': 'button', 'class': 'qs-btn-primary', 'click': function() { state.errorMsg = ''; state.screen = 'wan'; state.wanProto = 'pppoe'; renderAll(); } }, ['← 返回修改寬頻帳密'])
				])
			]);
		}

		function renderAll() {
			var content;
			if (state.screen === 'home') content = buildHome();
			else if (state.screen === 'wan') content = buildWan();
			else if (state.screen === 'wifi') content = buildWifi();
			else if (state.screen === 'admin') content = buildAdmin();
			else if (state.screen === 'applying') content = buildApplying();
			else if (state.screen === 'result_ok') content = buildResultOk();
			else content = buildResultErr();

			if (state.firstBoot) {
				dom.content(root, [
					E('div', { 'class': 'qs-modal-backdrop' }, [
						E('div', { 'class': 'qs-modal-box' }, [
							buildModalHeader(),
							content,
							buildModalEscape()
						])
					])
				]);
			} else {
				dom.content(root, [buildTopbar(), content]);
			}
		}

		renderAll();
		if (state.firstBoot && state.opMode === 'router')
			doDetectWan();
		return root;
	}
});
