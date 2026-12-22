'use strict';
import * as fs from 'fs';
import { connect } from 'ubus';
import { cursor } from 'uci';

const method = ARGV[0] ?? '';

function read_stdin_json() {
	try {
		let raw = fs.stdin.read('all');
		if (!raw || !length(trim(raw)))
			return {};
		let parsed = json(raw);
		return type(parsed) == 'object' ? parsed : {};
	} catch (e) {
		return {};
	}
}

function out_json(obj) {
	print(sprintf('%J\n', obj));
}

function run_cmd(cmd) {
	let p = fs.popen(cmd, 'r');
	if (!p)
		return '';
	let out = '';
	while (true) {
		let chunk = p.read(32768);
		if (chunk == null || !length(chunk))
			break;
		out += chunk;
		if (length(out) > 262144)
			break;
	}
	p.close();
	return out;
}

function safe_dev(name) {
	return (type(name) == 'string' && match(name, /^[A-Za-z0-9_.:-]{1,32}$/)) ? name : null;
}

function valid_ipv4(ip) {
	if (type(ip) != 'string')
		return false;
	let m = match(trim(ip), /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (!m)
		return false;
	for (let i = 1; i <= 4; i++) {
		let n = +m[i];
		if (n < 0 || n > 255)
			return false;
	}
	return true;
}

function to_list(val) {
	if (type(val) == 'array')
		return [ ...val ];
	if (type(val) == 'string' && length(trim(val)))
		return split(trim(val), /\s+/);
	return [];
}

function has_root_password() {
	let raw = fs.readfile('/etc/shadow');
	if (!raw)
		return false;
	for (let line in split(raw, '\n')) {
		if (substr(line, 0, 5) == 'root:') {
			let parts = split(line, ':');
			let hash = parts[1] ?? '';
			return length(hash) > 2 && hash != '!' && hash != '*' && hash != 'x';
		}
	}
	return false;
}

function discover_radios_and_ifaces(cfg) {
	let radios = {};
	let r5 = null, r24 = null;
	cfg.foreach('wireless', 'wifi-device', (s) => {
		let name = s['.name'];
		let band = lc('' + (s.band ?? ''));
		let hwmode = lc('' + (s.hwmode ?? ''));
		let ch = +(s.channel ?? 0);
		let is5 = (band == '5g' || hwmode == '11a' || ch >= 36);
		let is24 = (band == '2g' || hwmode == '11g' || hwmode == '11b' || (!is5 && band != '6g'));
		radios[name] = { name, band: is5 ? '5g' : (is24 ? '2g' : band), channel: '' + (s.channel ?? 'auto'), htmode: '' + (s.htmode ?? ''), disabled: '' + (s.disabled ?? '0') };
		if (is5 && !r5) r5 = name;
		if (is24 && !r24) r24 = name;
	});

	let if5 = null, if24 = null, sta = null;
	cfg.foreach('wireless', 'wifi-iface', (s) => {
		let mode = s.mode ?? 'ap';
		if (mode == 'sta') {
			if (!sta || s['.name'] == 'qs_wwan_sta')
				sta = s;
			return;
		}
		if (mode != 'ap')
			return;
		let dev = s.device;
		if (dev == r5 && !if5)
			if5 = s;
		else if (dev == r24 && !if24)
			if24 = s;
	});

	return { radios, r5, r24, if5, if24, sta };
}

function get_op_mode(cfg) {
	let m = lc('' + (cfg.get('quicksetup', 'main', 'op_mode') ?? ''));
	if (m == 'router' || m == 'ap' || m == 'repeater')
		return m;
	if (cfg.get('network', 'repeater', 'proto') == 'relay')
		return 'repeater';
	if (('' + (cfg.get('dhcp', 'lan', 'ignore') ?? '0')) == '1')
		return 'ap';
	return 'router';
}

function get_wan_phys_device(cfg, bus) {
	let dev = safe_dev(cfg.get('network', 'wan', 'device'));
	if (dev && fs.access('/sys/class/net/' + dev))
		return dev;
	if (bus) {
		try {
			let st = bus.call('network.interface.wan', 'status', {}) ?? {};
			let d2 = safe_dev(st.device);
			if (d2 && fs.access('/sys/class/net/' + d2))
				return d2;
		} catch (e) {}
	}
	for (let cand in ['wan', 'eth1', 'eth0']) {
		if (fs.access('/sys/class/net/' + cand))
			return cand;
	}
	return 'wan';
}

function set_br_lan_wan_port(cfg, include_wan) {
	let dev_sec = null;
	cfg.foreach('network', 'device', (s) => {
		if (s.name == 'br-lan' && !dev_sec)
			dev_sec = s;
	});
	if (!dev_sec)
		return;
	let ports = to_list(dev_sec.ports);
	let out = [];
	let has_wan = false;
	for (let p in ports) {
		if (p == 'wan') {
			has_wan = true;
			if (include_wan)
				push(out, p);
		} else {
			push(out, p);
		}
	}
	if (include_wan && !has_wan)
		push(out, 'wan');
	cfg.set('network', dev_sec['.name'], 'ports', out);
}

function set_lan_zone_extra_nets(cfg, extra_nets) {
	cfg.foreach('firewall', 'zone', (s) => {
		if (s.name != 'lan')
			return;
		let nets = to_list(s.network);
		let cleaned = [];
		let seen = {};
		for (let n in nets) {
			if (n == 'wwan' || n == 'repeater')
				continue;
			if (!seen[n]) {
				seen[n] = true;
				push(cleaned, n);
			}
		}
		if (!seen['lan']) {
			seen['lan'] = true;
			push(cleaned, 'lan');
		}
		for (let en in (extra_nets ?? [])) {
			if (!seen[en]) {
				seen[en] = true;
				push(cleaned, en);
			}
		}
		cfg.set('firewall', s['.name'], 'network', cleaned);
	});
}

function set_umdns_networks(cfg, nets) {
	if (!fs.access('/etc/config/umdns'))
		return;
	let found = false;
	cfg.foreach('umdns', 'umdns', (s) => {
		if (!found) {
			found = true;
			cfg.set('umdns', s['.name'], 'network', nets);
		}
	});
	if (found)
		cfg.commit('umdns');
}

function map_scan_encryption(enc) {
	if (type(enc) != 'object' || !enc.enabled)
		return 'none';
	let auths = type(enc.authentication) == 'array' ? enc.authentication : [];
	let has_sae = false, has_psk = false;
	for (let a in auths) {
		let al = lc('' + a);
		if (al == 'sae') has_sae = true;
		if (al == 'psk') has_psk = true;
	}
	if (has_sae && has_psk)
		return 'sae-mixed';
	if (has_sae)
		return 'sae';
	let wpas = type(enc.wpa) == 'array' ? enc.wpa : [];
	for (let w in wpas) {
		if (+w == 2)
			return 'psk2';
	}
	return 'psk2';
}

function handle_status() {
	let cfg = cursor();
	let bus = connect();
	let wan_st = {};
	let lan_st = {};
	let wwan_st = {};
	if (bus) {
		try { wan_st = bus.call('network.interface.wan', 'status', {}) ?? {}; } catch (e) {}
		try { lan_st = bus.call('network.interface.lan', 'status', {}) ?? {}; } catch (e) {}
		try { wwan_st = bus.call('network.interface.wwan', 'status', {}) ?? {}; } catch (e) {}
	}

	let op_mode = get_op_mode(cfg);
	let wan_proto = lc('' + (cfg.get('network', 'wan', 'proto') ?? 'dhcp'));
	if (wan_proto != 'pppoe' && wan_proto != 'dhcp' && wan_proto != 'static')
		wan_proto = 'dhcp';

	let wan_dev = get_wan_phys_device(cfg, bus);
	let wan_ip = replace(wan_st['ipv4-address']?.[0]?.address ?? ('' + (cfg.get('network', 'wan', 'ipaddr') ?? '')), /\/.*$/, '');
	let wan_gw = '';
	for (let r in (wan_st.route ?? [])) {
		if (r?.target == '0.0.0.0' && r?.mask == 0 && r?.nexthop) {
			wan_gw = r.nexthop;
			break;
		}
	}
	if (!length(wan_gw))
		wan_gw = '' + (cfg.get('network', 'wan', 'gateway') ?? '');

	let dns_val = cfg.get('network', 'wan', 'dns');
	let wan_dns = type(dns_val) == 'array' ? join(', ', dns_val) : ('' + (dns_val ?? ''));
	if (!length(wan_dns) && type(wan_st['dns-server']) == 'array')
		wan_dns = join(', ', wan_st['dns-server']);

	let lan_proto = lc('' + (cfg.get('network', 'lan', 'proto') ?? 'static'));
	let lan_ip = replace(lan_st['ipv4-address']?.[0]?.address ?? ('' + (cfg.get('network', 'lan', 'ipaddr') ?? '192.168.1.1')), /\/.*$/, '');
	let lan_gw = '' + (cfg.get('network', 'lan', 'gateway') ?? '');
	let lan_mask = '' + (cfg.get('network', 'lan', 'netmask') ?? '255.255.255.0');
	let wwan_ip = replace(wwan_st['ipv4-address']?.[0]?.address ?? '', /\/.*$/, '');

	let hostname = 'ImmortalWrt';
	cfg.foreach('system', 'system', (s) => {
		if (s.hostname) hostname = '' + s.hostname;
	});

	let w = discover_radios_and_ifaces(cfg);
	let ssid5 = '' + (w.if5?.ssid ?? 'Matcha');
	let ssid24 = '' + (w.if24?.ssid ?? 'Matcha-2.4G');
	let key = '' + (w.if5?.key ?? w.if24?.key ?? '');
	let merged = (w.if5 && w.if24) ? (ssid5 == ssid24) : false;
	let ch5 = w.r5 ? w.radios[w.r5]?.channel : '36';
	let avoid_dfs = (ch5 == '36' || ch5 == '40' || ch5 == '44' || ch5 == '48' || ch5 == '149' || ch5 == '153' || ch5 == '157' || ch5 == '161');
	let ft_enabled = ('' + (w.if5?.ieee80211r ?? w.if24?.ieee80211r ?? '0')) == '1';

	let fw_hw = '0';
	cfg.foreach('firewall', 'defaults', (s) => {
		fw_hw = '' + (s.flow_offloading_hw ?? '0');
	});

	let completed = ('' + (cfg.get('quicksetup', 'main', 'completed') ?? '0')) == '1';

	out_json({
		completed: completed,
		op_mode: op_mode,
		has_password: has_root_password(),
		has_maofan: fs.access('/usr/share/luci/menu.d/zzz-luci-app-maofan.json') ? true : false,
		has_relayd: fs.access('/usr/sbin/relayd') ? true : false,
		hostname: hostname,
		lan_ip: lan_ip,
		ap: {
			ip_mode: (op_mode == 'ap' && lan_proto == 'static') ? 'static' : 'dhcp',
			ip: (op_mode == 'ap' && lan_proto == 'static') ? lan_ip : '',
			mask: lan_mask,
			gateway: lan_gw,
			up: !!lan_st.up
		},
		repeater: {
			radio: '' + (w.sta?.device ?? w.r5 ?? w.r24 ?? 'radio1'),
			ssid: '' + (w.sta?.ssid ?? ''),
			enc: '' + (w.sta?.encryption ?? 'sae-mixed'),
			key: '' + (w.sta?.key ?? ''),
			wwan_up: !!wwan_st.up,
			wwan_ip: wwan_ip
		},
		wan: {
			proto: wan_proto,
			device: wan_dev,
			up: !!wan_st.up,
			ip: wan_ip,
			gateway: wan_gw,
			mask: '' + (cfg.get('network', 'wan', 'netmask') ?? '255.255.255.0'),
			dns: wan_dns,
			username: '' + (cfg.get('network', 'wan', 'username') ?? ''),
			password: '' + (cfg.get('network', 'wan', 'password') ?? '')
		},
		wifi: {
			has5g: !!w.if5,
			has24g: !!w.if24,
			r5: w.r5 ?? 'radio1',
			r24: w.r24 ?? 'radio0',
			ssid5: ssid5,
			ssid24: ssid24,
			key: key,
			merged: merged,
			avoid_dfs: avoid_dfs,
			ft_enabled: ft_enabled
		},
		accurate_traffic: (fw_hw == '0')
	});
}

function handle_scan_wifi() {
	let cfg = cursor();
	let bus = connect();
	let w = discover_radios_and_ifaces(cfg);
	let results = [];
	let seen = {};

	if (!bus) {
		out_json({ ok: false, error: '無法連接 ubus 掃描無線網路', networks: [] });
		return;
	}

	let devs_res = null;
	try { devs_res = bus.call('iwinfo', 'devices', {}); } catch (e) {}
	let devs = type(devs_res?.devices) == 'array' ? devs_res.devices : [];

	// Map each wireless netdev to its radio & band via iwinfo info
	let scanned_radios = {};
	for (let dev in devs) {
		let info = null;
		try { info = bus.call('iwinfo', 'info', { device: dev }); } catch (e) {}
		let freq = +(info?.frequency ?? 0);
		let is5 = (freq >= 4900) || (index(dev, 'phy1') == 0);
		let band = is5 ? '5g' : '2g';
		let radio = is5 ? (w.r5 ?? 'radio1') : (w.r24 ?? 'radio0');
		if (scanned_radios[radio])
			continue;
		scanned_radios[radio] = true;

		let scan_res = null;
		try { scan_res = bus.call('iwinfo', 'scan', { device: dev }); } catch (e) {}
		let list = type(scan_res?.results) == 'array' ? scan_res.results : [];
		for (let item in list) {
			let ssid = trim('' + (item?.ssid ?? ''));
			if (!length(ssid))
				continue;
			let sig = +(item?.signal ?? -90);
			let q = +(item?.quality ?? 0);
			let qmax = +(item?.quality_max ?? 70);
			let pct = qmax > 0 ? int((q * 100) / qmax) : 0;
			if (pct > 100) pct = 100;
			if (pct < 0) pct = 0;
			let enc = map_scan_encryption(item?.encryption);
			let key_id = ssid + '|' + band;
			if (!seen[key_id] || sig > seen[key_id].signal) {
				seen[key_id] = {
					ssid: ssid,
					bssid: '' + (item?.bssid ?? ''),
					band: band,
					radio: radio,
					channel: +(item?.channel ?? 0),
					signal: sig,
					quality_pct: pct,
					encryption: enc,
					open: (enc == 'none')
				};
			}
		}
	}

	for (let k, v in seen)
		push(results, v);

	sort(results, (a, b) => (b.signal - a.signal));
	out_json({ ok: true, networks: results });
}

function handle_detect_wan() {
	let cfg = cursor();
	let bus = connect();
	let dev = get_wan_phys_device(cfg, bus);
	if (!dev || !fs.access('/sys/class/net/' + dev)) {
		out_json({ result: 'nocable', carrier: false, device: dev ?? '' });
		return;
	}

	let oper = trim(fs.readfile('/sys/class/net/' + dev + '/operstate') ?? '');
	if (oper == 'down')
		system('ip link set dev ' + dev + ' up 2>/dev/null');

	let carrier = trim(fs.readfile('/sys/class/net/' + dev + '/carrier') ?? '0');
	if (carrier != '1') {
		out_json({ result: 'nocable', carrier: false, device: dev });
		return;
	}

	let wan_st = {};
	if (bus) {
		try { wan_st = bus.call('network.interface.wan', 'status', {}) ?? {}; } catch (e) {}
	}
	let cur_proto = lc('' + (cfg.get('network', 'wan', 'proto') ?? ''));

	let pppoe_found = false;
	let ac_name = '';
	if (wan_st.up && cur_proto == 'pppoe') {
		pppoe_found = true;
	} else if (fs.access('/usr/sbin/pppoe-discovery')) {
		let pout = run_cmd('/usr/sbin/pppoe-discovery -I ' + dev + ' -t 2 -a 1 2>&1');
		if (index(pout, 'Access-Concentrator:') >= 0 || index(pout, 'PADO') >= 0) {
			pppoe_found = true;
			let m = match(pout, /Access-Concentrator:\s*([^\r\n]+)/);
			if (m) ac_name = trim(m[1]);
		}
	} else if (fs.access('/usr/sbin/pppd')) {
		let pcmd = "sh -c 'LOG=/tmp/qs-pppoe-probe.log; rm -f \"$LOG\"; " +
			"/usr/sbin/pppd plugin pppoe.so nic-" + dev + " nodetach nopersist maxfail 1 nodefaultroute noipdefault noauth " +
			"user __qs_probe__ password __qs_probe__ ip-up-script /bin/true ip-down-script /bin/true logfile \"$LOG\" >/dev/null 2>&1 & " +
			"PID=$!; i=0; while [ $i -lt 5 ]; do " +
			"  grep -qE \"PPP session is|Connected to|Timeout waiting for PADO\" \"$LOG\" 2>/dev/null && break; " +
			"  kill -0 $PID 2>/dev/null || break; sleep 1; i=$((i+1)); " +
			"done; kill $PID 2>/dev/null; wait $PID 2>/dev/null; cat \"$LOG\" 2>/dev/null; rm -f \"$LOG\"'";
		let pout = run_cmd(pcmd);
		if (index(pout, 'PPP session is') >= 0 || index(pout, 'Connected to ') >= 0) {
			pppoe_found = true;
			let m = match(pout, /Connected to ([0-9A-Fa-f:]{17})/);
			if (m) ac_name = m[1];
		}
	}

	let dhcp_found = false;
	let dhcp_ip = '';
	if (fs.access('/sbin/udhcpc')) {
		let dout = run_cmd('/sbin/udhcpc -n -q -t 2 -T 1 -s /bin/true -i ' + dev + ' 2>&1');
		let dm = match(dout, /lease of ([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+) obtained/i);
		if (dm) {
			dhcp_found = true;
			dhcp_ip = dm[1];
		}
	}

	let result = 'static';
	if (pppoe_found)
		result = 'pppoe';
	else if (dhcp_found)
		result = 'dhcp';

	out_json({
		result: result,
		carrier: true,
		device: dev,
		pppoe_found: pppoe_found,
		dhcp_found: dhcp_found,
		both: pppoe_found && dhcp_found,
		ac_name: ac_name,
		dhcp_ip: dhcp_ip
	});
}

function handle_verify_wan() {
	let cfg = cursor();
	let bus = connect();
	let op_mode = get_op_mode(cfg);

	if (op_mode == 'ap') {
		let lan_st = {};
		if (bus) {
			try { lan_st = bus.call('network.interface.lan', 'status', {}) ?? {}; } catch (e) {}
		}
		let ip = lan_st['ipv4-address']?.[0]?.address ?? '';
		out_json({
			op_mode: 'ap',
			up: !!lan_st.up && length(ip) > 0,
			pending: !!lan_st.pending,
			proto: 'ap',
			ip: ip,
			auth_failed: false
		});
		return;
	}

	if (op_mode == 'repeater') {
		let wwan_st = {};
		if (bus) {
			try { wwan_st = bus.call('network.interface.wwan', 'status', {}) ?? {}; } catch (e) {}
		}
		let ip = wwan_st['ipv4-address']?.[0]?.address ?? '';
		let up = !!wwan_st.up && length(ip) > 0;
		out_json({
			op_mode: 'repeater',
			up: up,
			pending: !!wwan_st.pending,
			proto: 'repeater',
			ip: ip,
			auth_failed: false
		});
		return;
	}

	let wan_st = {};
	if (bus) {
		try { wan_st = bus.call('network.interface.wan', 'status', {}) ?? {}; } catch (e) {}
	}
	let proto = lc('' + (cfg.get('network', 'wan', 'proto') ?? 'dhcp'));
	let ip = wan_st['ipv4-address']?.[0]?.address ?? '';
	let up = !!wan_st.up && length(ip) > 0;
	let auth_failed = false;

	if (!up && proto == 'pppoe') {
		let logs = run_cmd('/sbin/logread -l 60 2>/dev/null');
		if (match(logs, /(CHAP|PAP|MS-CHAP)\s+authentication\s+failed/i))
			auth_failed = true;
	}

	out_json({
		op_mode: 'router',
		up: up,
		pending: !!wan_st.pending,
		proto: proto,
		ip: ip,
		auth_failed: auth_failed
	});
}

function set_root_password(pass) {
	if (type(pass) != 'string' || !length(pass) || index(pass, '\n') >= 0 || index(pass, '\r') >= 0)
		return false;
	let p = fs.popen('/bin/passwd root >/dev/null 2>&1', 'w');
	if (!p)
		return false;
	p.write(pass + '\n' + pass + '\n');
	let rc = p.close();
	return rc == 0;
}

function handle_apply() {
	let args = read_stdin_json();
	let cfg = cursor();

	// Backup configs to RAM before applying
	system('mkdir -p /tmp/quicksetup-backup && cp -f /etc/config/network /etc/config/wireless /etc/config/firewall /etc/config/dhcp /etc/config/system /tmp/quicksetup-backup/ 2>/dev/null || true');

	let prev_mode = get_op_mode(cfg);
	let op_mode = lc('' + (args.op_mode ?? prev_mode));
	if (op_mode != 'router' && op_mode != 'ap' && op_mode != 'repeater')
		op_mode = 'router';

	let reload_wan = false;
	let restart_network = false;
	let reload_wifi = false;
	let reload_fw = false;
	let reload_dhcp = false;
	let reload_relayd = false;
	let reload_umdns = false;
	let admin_changed = false;
	let sta_radio = null;

	// 1. Apply Operating Mode / WAN / AP / Repeater
	if (args.apply_wan) {
		let mode_changed = (op_mode != prev_mode);

		if (op_mode == 'router') {
			let proto = lc('' + (args.wan_proto ?? ''));
			if (proto != 'pppoe' && proto != 'dhcp' && proto != 'static') {
				out_json({ ok: false, error: '不支援的連線類型' });
				return;
			}
			if (proto == 'pppoe') {
				let u = trim('' + (args.pppoe_user ?? ''));
				let pw = '' + (args.pppoe_pass ?? '');
				if (!length(u) || !length(pw)) {
					out_json({ ok: false, error: '請輸入寬頻帳號與密碼' });
					return;
				}
				cfg.set('network', 'wan', 'proto', 'pppoe');
				cfg.set('network', 'wan', 'username', u);
				cfg.set('network', 'wan', 'password', pw);
				cfg.set('network', 'wan', 'ipv6', 'auto');
				cfg.delete('network', 'wan', 'ipaddr');
				cfg.delete('network', 'wan', 'netmask');
				cfg.delete('network', 'wan', 'gateway');
				cfg.set('network', 'wan', 'peerdns', '0');
				cfg.set('network', 'wan', 'dns', [ '1.1.1.1', '8.8.8.8' ]);
			} else if (proto == 'dhcp') {
				cfg.set('network', 'wan', 'proto', 'dhcp');
				cfg.delete('network', 'wan', 'username');
				cfg.delete('network', 'wan', 'password');
				cfg.delete('network', 'wan', 'ipaddr');
				cfg.delete('network', 'wan', 'netmask');
				cfg.delete('network', 'wan', 'gateway');
				cfg.set('network', 'wan', 'peerdns', '0');
				cfg.set('network', 'wan', 'dns', [ '1.1.1.1', '8.8.8.8' ]);
			} else if (proto == 'static') {
				let ip = trim('' + (args.static_ip ?? ''));
				let mask = trim('' + (args.static_mask ?? '255.255.255.0'));
				let gw = trim('' + (args.static_gw ?? ''));
				if (!valid_ipv4(ip) || !valid_ipv4(mask) || !valid_ipv4(gw)) {
					out_json({ ok: false, error: '請輸入正確的 IP 位址、子網路遮罩與預設閘道' });
					return;
				}
				cfg.set('network', 'wan', 'proto', 'static');
				cfg.set('network', 'wan', 'ipaddr', ip);
				cfg.set('network', 'wan', 'netmask', mask);
				cfg.set('network', 'wan', 'gateway', gw);
				cfg.delete('network', 'wan', 'username');
				cfg.delete('network', 'wan', 'password');
				let dns_list = [];
				for (let tok in split(trim('' + (args.static_dns ?? '')), /[\s,]+/)) {
					if (valid_ipv4(tok))
						push(dns_list, tok);
				}
				if (!length(dns_list))
					dns_list = [ '1.1.1.1', '8.8.8.8' ];
				cfg.set('network', 'wan', 'peerdns', '0');
				cfg.set('network', 'wan', 'dns', dns_list);
			}

			// Ensure router-mode network / dhcp / firewall / wireless are restored cleanly
			cfg.set('network', 'wan', 'device', 'wan');
			cfg.delete('network', 'wan', 'disabled');
			if (cfg.get('network', 'wan6'))
				cfg.delete('network', 'wan6', 'disabled');
			cfg.delete('network', 'wwan');
			cfg.delete('network', 'repeater');
			set_br_lan_wan_port(cfg, false);

			if (mode_changed || cfg.get('network', 'lan', 'proto') != 'static' || cfg.get('network', 'lan', 'ipaddr') == '192.168.99.1') {
				cfg.set('network', 'lan', 'proto', 'static');
				cfg.set('network', 'lan', 'ipaddr', '192.168.1.1');
				cfg.set('network', 'lan', 'netmask', '255.255.255.0');
				cfg.delete('network', 'lan', 'gateway');
				cfg.delete('network', 'lan', 'dns');
				cfg.delete('network', 'lan', 'peerdns');
				restart_network = true;
			}
			cfg.commit('network');

			if (mode_changed || ('' + (cfg.get('dhcp', 'lan', 'ignore') ?? '0')) == '1') {
				cfg.delete('dhcp', 'lan', 'ignore');
				cfg.set('dhcp', 'lan', 'ra', 'server');
				cfg.set('dhcp', 'lan', 'dhcpv6', 'server');
				cfg.commit('dhcp');
				reload_dhcp = true;
			}

			if (mode_changed) {
				set_lan_zone_extra_nets(cfg, []);
				cfg.commit('firewall');
				reload_fw = true;
				set_umdns_networks(cfg, [ 'lan' ]);
				reload_umdns = true;
				if (cfg.get('wireless', 'qs_wwan_sta')) {
					cfg.delete('wireless', 'qs_wwan_sta');
					cfg.commit('wireless');
					reload_wifi = true;
				}
				reload_relayd = true;
			}
			reload_wan = true;

		} else if (op_mode == 'ap') {
			let ap_ip_mode = lc('' + (args.ap_ip_mode ?? 'dhcp'));
			if (ap_ip_mode != 'dhcp' && ap_ip_mode != 'static')
				ap_ip_mode = 'dhcp';

			if (ap_ip_mode == 'static') {
				let aip = trim('' + (args.ap_ip ?? ''));
				let amask = trim('' + (args.ap_mask ?? '255.255.255.0'));
				let agw = trim('' + (args.ap_gw ?? ''));
				if (!valid_ipv4(aip) || !valid_ipv4(amask) || !valid_ipv4(agw)) {
					out_json({ ok: false, error: '請輸入正確的 AP 管理 IP、子網路遮罩與主路由器閘道' });
					return;
				}
				cfg.set('network', 'lan', 'proto', 'static');
				cfg.set('network', 'lan', 'ipaddr', aip);
				cfg.set('network', 'lan', 'netmask', amask);
				cfg.set('network', 'lan', 'gateway', agw);
				cfg.set('network', 'lan', 'peerdns', '0');
				cfg.set('network', 'lan', 'dns', [ '1.1.1.1', '8.8.8.8' ]);
			} else {
				cfg.set('network', 'lan', 'proto', 'dhcp');
				cfg.delete('network', 'lan', 'ipaddr');
				cfg.delete('network', 'lan', 'netmask');
				cfg.delete('network', 'lan', 'gateway');
				cfg.delete('network', 'lan', 'dns');
				cfg.delete('network', 'lan', 'peerdns');
			}

			// Bridge physical WAN port into br-lan (all 4 ports become LAN)
			set_br_lan_wan_port(cfg, true);
			if (cfg.get('network', 'wan'))
				cfg.set('network', 'wan', 'disabled', '1');
			if (cfg.get('network', 'wan6'))
				cfg.set('network', 'wan6', 'disabled', '1');
			cfg.delete('network', 'wwan');
			cfg.delete('network', 'repeater');
			cfg.commit('network');

			// Disable LAN DHCP / IPv6 RA so main router handles all leases
			cfg.set('dhcp', 'lan', 'ignore', '1');
			cfg.set('dhcp', 'lan', 'ra', 'disabled');
			cfg.set('dhcp', 'lan', 'dhcpv6', 'disabled');
			cfg.commit('dhcp');

			set_lan_zone_extra_nets(cfg, []);
			cfg.commit('firewall');
			set_umdns_networks(cfg, [ 'lan' ]);

			if (cfg.get('wireless', 'qs_wwan_sta')) {
				cfg.delete('wireless', 'qs_wwan_sta');
				cfg.commit('wireless');
				reload_wifi = true;
			}

			restart_network = true;
			reload_dhcp = true;
			reload_fw = true;
			reload_umdns = true;
			reload_relayd = true;

		} else if (op_mode == 'repeater') {
			if (!fs.access('/usr/sbin/relayd')) {
				out_json({ ok: false, error: '系統缺少 relayd 套件，無法啟用同網段無線中繼模式' });
				return;
			}
			let rep_ssid = trim('' + (args.rep_ssid ?? ''));
			let rep_enc = lc(trim('' + (args.rep_enc ?? 'sae-mixed')));
			let rep_key = '' + (args.rep_key ?? '');
			if (!length(rep_ssid) || length(rep_ssid) > 32) {
				out_json({ ok: false, error: '請選擇或輸入上游 Wi-Fi 名稱' });
				return;
			}
			if (rep_enc != 'none' && rep_enc != 'psk' && rep_enc != 'psk2' && rep_enc != 'sae' && rep_enc != 'sae-mixed')
				rep_enc = 'sae-mixed';
			if (rep_enc != 'none' && (length(rep_key) < 8 || length(rep_key) > 63)) {
				out_json({ ok: false, error: '上游 Wi-Fi 密碼長度需為 8–63 字元' });
				return;
			}

			let w_rep = discover_radios_and_ifaces(cfg);
			let rep_radio = trim('' + (args.rep_radio ?? ''));
			if (!w_rep.radios[rep_radio])
				rep_radio = w_rep.r5 ?? w_rep.r24 ?? 'radio1';
			sta_radio = rep_radio;

			// Bridge physical WAN port into br-lan so all 4 wired ports also bridge to upstream Wi-Fi
			set_br_lan_wan_port(cfg, true);
			if (cfg.get('network', 'wan'))
				cfg.set('network', 'wan', 'disabled', '1');
			if (cfg.get('network', 'wan6'))
				cfg.set('network', 'wan6', 'disabled', '1');

			// Collision-free fallback management subnet on br-lan (official OpenWrt relayd pattern)
			cfg.set('network', 'lan', 'proto', 'static');
			cfg.set('network', 'lan', 'ipaddr', '192.168.99.1');
			cfg.set('network', 'lan', 'netmask', '255.255.255.0');
			cfg.delete('network', 'lan', 'gateway');
			cfg.delete('network', 'lan', 'dns');
			cfg.delete('network', 'lan', 'peerdns');

			// Upstream wireless client network (gets real IP from main router)
			if (!cfg.get('network', 'wwan'))
				cfg.set('network', 'wwan', 'interface');
			cfg.set('network', 'wwan', 'proto', 'dhcp');
			cfg.set('network', 'wwan', 'peerdns', '0');
			cfg.set('network', 'wwan', 'dns', [ '1.1.1.1', '8.8.8.8' ]);

			// Same-subnet relayd pseudo-bridge between lan (br-lan) and wwan
			if (!cfg.get('network', 'repeater'))
				cfg.set('network', 'repeater', 'interface');
			cfg.set('network', 'repeater', 'proto', 'relay');
			cfg.set('network', 'repeater', 'network', [ 'lan', 'wwan' ]);
			cfg.set('network', 'repeater', 'forward_bcast', '1');
			cfg.set('network', 'repeater', 'forward_dhcp', '1');
			cfg.delete('network', 'repeater', 'disabled');
			cfg.commit('network');

			// Disable LAN DHCP / IPv6 RA so downstream clients get leases directly from main router
			cfg.set('dhcp', 'lan', 'ignore', '1');
			cfg.set('dhcp', 'lan', 'ra', 'disabled');
			cfg.set('dhcp', 'lan', 'dhcpv6', 'disabled');
			cfg.commit('dhcp');

			// Allow relayd & management access across lan + wwan + repeater
			set_lan_zone_extra_nets(cfg, [ 'wwan', 'repeater' ]);
			cfg.commit('firewall');
			set_umdns_networks(cfg, [ 'lan', 'wwan' ]);

			// Configure STA interface on selected radio & set radio channel='auto' to match upstream AP
			cfg.set('wireless', rep_radio, 'disabled', '0');
			cfg.set('wireless', rep_radio, 'country', 'TW');
			cfg.set('wireless', rep_radio, 'channel', 'auto');
			if (!cfg.get('wireless', 'qs_wwan_sta'))
				cfg.set('wireless', 'qs_wwan_sta', 'wifi-iface');
			cfg.set('wireless', 'qs_wwan_sta', 'device', rep_radio);
			cfg.set('wireless', 'qs_wwan_sta', 'mode', 'sta');
			cfg.set('wireless', 'qs_wwan_sta', 'network', 'wwan');
			cfg.set('wireless', 'qs_wwan_sta', 'ssid', rep_ssid);
			cfg.set('wireless', 'qs_wwan_sta', 'encryption', rep_enc);
			cfg.delete('wireless', 'qs_wwan_sta', 'ieee80211w');
			if (rep_enc == 'none') {
				cfg.delete('wireless', 'qs_wwan_sta', 'key');
			} else {
				cfg.set('wireless', 'qs_wwan_sta', 'key', rep_key);
			}
			cfg.set('wireless', 'qs_wwan_sta', 'disabled', '0');
			cfg.commit('wireless');

			restart_network = true;
			reload_wifi = true;
			reload_dhcp = true;
			reload_fw = true;
			reload_relayd = true;
			reload_umdns = true;
		}
	}

	// 2. Apply Wi-Fi & optional traffic accuracy tuning
	if (args.apply_wifi) {
		let merged = !!args.merged;
		let s5 = trim('' + (args.ssid5 ?? ''));
		let s24 = merged ? s5 : trim('' + (args.ssid24 ?? ''));
		let key = '' + (args.wifi_key ?? '');
		if (!length(s5) || length(s5) > 32 || (!merged && (!length(s24) || length(s24) > 32))) {
			out_json({ ok: false, error: 'Wi-Fi 名稱長度需為 1–32 字元' });
			return;
		}
		if (length(key) < 8 || length(key) > 63) {
			out_json({ ok: false, error: 'Wi-Fi 密碼長度需為 8–63 字元' });
			return;
		}

		let w = discover_radios_and_ifaces(cfg);
		if (!sta_radio && op_mode == 'repeater' && w.sta?.device)
			sta_radio = w.sta.device;

		let avoid_dfs = (args.avoid_dfs !== false);
		let ft_enabled = !!args.ft_enabled;

		for (let rname, rinfo in w.radios) {
			cfg.set('wireless', rname, 'country', 'TW');
			cfg.set('wireless', rname, 'disabled', '0');
			if (sta_radio && rname == sta_radio) {
				// Radio hosting repeater STA must stay on channel 'auto' to lock onto upstream AP
				cfg.set('wireless', rname, 'channel', 'auto');
			} else if (rinfo.band == '5g') {
				if (avoid_dfs) {
					cfg.set('wireless', rname, 'channel', '36');
					cfg.set('wireless', rname, 'htmode', 'HE80');
				}
			} else if (rinfo.band == '2g') {
				cfg.set('wireless', rname, 'channel', 'auto');
			}
		}

		let apply_iface = (sec, ssid, domain) => {
			if (!sec) return;
			let name = sec['.name'];
			cfg.set('wireless', name, 'disabled', '0');
			cfg.set('wireless', name, 'ssid', ssid);
			cfg.set('wireless', name, 'encryption', 'sae-mixed');
			cfg.set('wireless', name, 'ieee80211w', '1');
			cfg.set('wireless', name, 'key', key);
			if (ft_enabled) {
				cfg.set('wireless', name, 'ieee80211r', '1');
				cfg.set('wireless', name, 'ft_over_ds', '0');
				cfg.set('wireless', name, 'ft_psk_generate_local', '1');
				cfg.set('wireless', name, 'mobility_domain', domain);
			} else {
				cfg.delete('wireless', name, 'ieee80211r');
				cfg.delete('wireless', name, 'ft_over_ds');
				cfg.delete('wireless', name, 'ft_psk_generate_local');
				cfg.delete('wireless', name, 'mobility_domain');
			}
		};

		apply_iface(w.if5, s5, '4f57');
		apply_iface(w.if24, merged ? s5 : s24, merged ? '4f57' : '4f58');
		cfg.commit('wireless');
		reload_wifi = true;

		if (args.accurate_traffic != null) {
			let acc = !!args.accurate_traffic;
			cfg.foreach('firewall', 'defaults', (s) => {
				let fn = s['.name'];
				if (acc) {
					cfg.set('firewall', fn, 'flow_offloading', '0');
					cfg.set('firewall', fn, 'flow_offloading_hw', '0');
				} else {
					cfg.set('firewall', fn, 'flow_offloading', '1');
					cfg.set('firewall', fn, 'flow_offloading_hw', '1');
				}
			});
			cfg.commit('firewall');
			reload_fw = true;
		}
	}

	// 3. Apply Admin Password
	if (args.apply_admin) {
		let amode = '' + (args.admin_mode ?? 'keep');
		let new_pass = '';
		if (amode == 'same_wifi') {
			new_pass = '' + (args.wifi_key ?? '');
			if (!length(new_pass)) {
				let w = discover_radios_and_ifaces(cfg);
				new_pass = '' + (w.if5?.key ?? w.if24?.key ?? '');
			}
		} else if (amode == 'custom') {
			new_pass = '' + (args.admin_pass ?? '');
		}
		if (amode == 'same_wifi' || amode == 'custom') {
			if (length(new_pass) < 4) {
				out_json({ ok: false, error: '管理密碼長度至少需 4 碼' });
				return;
			}
			if (!set_root_password(new_pass)) {
				out_json({ ok: false, error: '寫入管理密碼失敗' });
				return;
			}
			admin_changed = true;
		}
	}

	// Ensure Taipei timezone & record op_mode + completed
	cfg.foreach('system', 'system', (s) => {
		cfg.set('system', s['.name'], 'timezone', 'CST-8');
		cfg.set('system', s['.name'], 'zonename', 'Asia/Taipei');
	});
	cfg.commit('system');

	if (!cfg.get('quicksetup', 'main'))
		cfg.set('quicksetup', 'main', 'main');
	cfg.set('quicksetup', 'main', 'op_mode', op_mode);
	if (args.mark_completed !== false)
		cfg.set('quicksetup', 'main', 'completed', '1');
	cfg.commit('quicksetup');

	// Synchronously remove captive portal UCI rules and restart dnsmasq BEFORE returning
	if (args.mark_completed !== false) {
		let d_addrs = cfg.get('dhcp', '@dnsmasq[0]', 'address');
		let cleaned_dhcp = false;
		if (type(d_addrs) == 'array') {
			let kept = [];
			for (let a in d_addrs) {
				if (substr('' + a, 0, 3) == '/#/')
					cleaned_dhcp = true;
				else
					push(kept, a);
			}
			if (cleaned_dhcp) {
				if (length(kept))
					cfg.set('dhcp', '@dnsmasq[0]', 'address', kept);
				else
					cfg.delete('dhcp', '@dnsmasq[0]', 'address');
				cfg.commit('dhcp');
			}
		} else if (type(d_addrs) == 'string' && substr(d_addrs, 0, 3) == '/#/') {
			cfg.delete('dhcp', '@dnsmasq[0]', 'address');
			cfg.commit('dhcp');
			cleaned_dhcp = true;
		}
		if (cfg.get('uhttpd', 'main', 'error_page') == '/cgi-bin/portal') {
			cfg.delete('uhttpd', 'main', 'error_page');
			cfg.commit('uhttpd');
		}
		if (cleaned_dhcp)
			system('/etc/init.d/dnsmasq restart >/dev/null 2>&1 || true');
	}

	// Reload services asynchronously in a detached session via setsid
	let cmds = [];
	if (args.mark_completed !== false)
		push(cmds, '/etc/init.d/uhttpd restart >/dev/null 2>&1');
	if (restart_network)
		push(cmds, '/etc/init.d/network restart >/dev/null 2>&1');
	else if (reload_wan)
		push(cmds, '/sbin/ifup wan >/dev/null 2>&1');
	if (reload_dhcp) {
		push(cmds, '/etc/init.d/dnsmasq restart >/dev/null 2>&1');
		push(cmds, '/etc/init.d/odhcpd restart >/dev/null 2>&1');
	}
	if (reload_fw)
		push(cmds, '/etc/init.d/firewall reload >/dev/null 2>&1');
	if (reload_wifi)
		push(cmds, '/sbin/wifi reload >/dev/null 2>&1');
	if (reload_relayd && fs.access('/etc/init.d/relayd')) {
		if (op_mode == 'repeater') {
			push(cmds, '/etc/init.d/relayd enable >/dev/null 2>&1');
			push(cmds, 'sleep 3 && /etc/init.d/relayd restart >/dev/null 2>&1');
		} else {
			push(cmds, '/etc/init.d/relayd stop >/dev/null 2>&1');
			push(cmds, '/etc/init.d/relayd disable >/dev/null 2>&1');
		}
	}
	if (reload_umdns && fs.access('/etc/init.d/umdns'))
		push(cmds, '/etc/init.d/umdns restart >/dev/null 2>&1');

	if (length(cmds)) {
		let script_body = '#!/bin/sh\nsleep 2\nlogger -t quicksetup "applying reloads (mode=' + op_mode + ')"\n' + join('\n', cmds) + '\nlogger -t quicksetup "reloads done"\nrm -f /tmp/qs-reload.sh\n';
		fs.writefile('/tmp/qs-reload.sh', script_body);
		system('/usr/bin/setsid /bin/sh /tmp/qs-reload.sh </dev/null >/dev/null 2>&1 &');
	}

	out_json({
		ok: true,
		op_mode: op_mode,
		reloaded_wan: reload_wan || restart_network,
		reloaded_wifi: reload_wifi,
		admin_changed: admin_changed
	});
}

function handle_skip() {
	let cfg = cursor();
	if (!cfg.get('quicksetup', 'main'))
		cfg.set('quicksetup', 'main', 'main');
	cfg.set('quicksetup', 'main', 'completed', '1');
	cfg.commit('quicksetup');
	if (fs.access('/usr/libexec/quicksetup-portal'))
		system('/usr/libexec/quicksetup-portal disable >/dev/null 2>&1 || true');
	out_json({ ok: true });
}

function build_autoreboot_cron(mode, days, dom, hour, minute) {
	let expr = '';
	if (mode == 'daily')
		expr = sprintf('%d %d * * *', minute, hour);
	else if (mode == 'monthly')
		expr = sprintf('%d %d %d * *', minute, hour, dom);
	else
		expr = sprintf('%d %d * * %s', minute, hour, days);
	return expr + ' sleep 70 && touch /etc/banner && /sbin/reboot # quicksetup-autoreboot';
}

function handle_autoreboot_get() {
	let cfg = cursor();
	let enabled = ('' + (cfg.get('quicksetup', 'autoreboot', 'enabled') ?? '0')) == '1';
	let mode = lc('' + (cfg.get('quicksetup', 'autoreboot', 'mode') ?? 'weekly'));
	if (mode != 'daily' && mode != 'weekly' && mode != 'monthly')
		mode = 'weekly';
	let days = '' + (cfg.get('quicksetup', 'autoreboot', 'days') ?? '0');
	let dom = +(cfg.get('quicksetup', 'autoreboot', 'dom') ?? 1);
	if (dom < 1 || dom > 28) dom = 1;
	let hour = +(cfg.get('quicksetup', 'autoreboot', 'hour') ?? 4);
	if (hour < 0 || hour > 23) hour = 4;
	let minute = +(cfg.get('quicksetup', 'autoreboot', 'minute') ?? 0);
	if (minute < 0 || minute > 59) minute = 0;

	let now_str = trim(run_cmd('date "+%Y-%m-%d %H:%M:%S" 2>/dev/null'));
	let cron_running = length(trim(run_cmd('pidof crond 2>/dev/null'))) > 0;
	let cron_line = enabled ? build_autoreboot_cron(mode, days, dom, hour, minute) : '';

	out_json({
		ok: true,
		enabled: enabled,
		mode: mode,
		days: days,
		dom: dom,
		hour: hour,
		minute: minute,
		now: now_str,
		cron_running: cron_running,
		cron_line: cron_line
	});
}

function handle_autoreboot_set() {
	let args = read_stdin_json();
	let cfg = cursor();

	let enabled = !!args.enabled;
	let mode = lc(trim('' + (args.mode ?? 'weekly')));
	if (mode != 'daily' && mode != 'weekly' && mode != 'monthly') {
		out_json({ ok: false, error: '不支援的排程週期' });
		return;
	}

	let hour = +(args.hour ?? 4);
	let minute = +(args.minute ?? 0);
	let dom = +(args.dom ?? 1);
	if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
		out_json({ ok: false, error: '請輸入正確的重啟時間（00:00–23:59）' });
		return;
	}
	if (dom < 1 || dom > 28) {
		out_json({ ok: false, error: '每月日期需介於 1 至 28 號之間' });
		return;
	}

	// Sanitize weekdays list ("0,3,6" where 0=Sun..6=Sat)
	let day_seen = {};
	let day_arr = [];
	for (let tok in split('' + (args.days ?? ''), /[\s,]+/)) {
		if (match(tok, /^[0-6]$/)) {
			if (!day_seen[tok]) {
				day_seen[tok] = true;
				push(day_arr, tok);
			}
		}
	}
	sort(day_arr);
	if (enabled && mode == 'weekly' && !length(day_arr)) {
		out_json({ ok: false, error: '請至少勾選一個星期幾' });
		return;
	}
	let days = length(day_arr) ? join(',', day_arr) : '0';

	if (!cfg.get('quicksetup', 'autoreboot'))
		cfg.set('quicksetup', 'autoreboot', 'autoreboot');
	cfg.set('quicksetup', 'autoreboot', 'enabled', enabled ? '1' : '0');
	cfg.set('quicksetup', 'autoreboot', 'mode', mode);
	cfg.set('quicksetup', 'autoreboot', 'days', days);
	cfg.set('quicksetup', 'autoreboot', 'dom', '' + dom);
	cfg.set('quicksetup', 'autoreboot', 'hour', '' + hour);
	cfg.set('quicksetup', 'autoreboot', 'minute', '' + minute);
	cfg.commit('quicksetup');

	// Update /etc/crontabs/root while preserving all other user cron lines
	system('mkdir -p /etc/crontabs');
	let existing = fs.readfile('/etc/crontabs/root') ?? '';
	let kept = [];
	for (let line in split(existing, '\n')) {
		if (index(line, '# quicksetup-autoreboot') >= 0)
			continue;
		if (length(trim(line)))
			push(kept, line);
	}
	let cron_line = '';
	if (enabled) {
		cron_line = build_autoreboot_cron(mode, days, dom, hour, minute);
		push(kept, cron_line);
	}
	let new_content = length(kept) ? (join('\n', kept) + '\n') : '';
	fs.writefile('/etc/crontabs/root', new_content);

	if (enabled || length(kept)) {
		system('/etc/init.d/cron enable >/dev/null 2>&1 || true');
		system('/etc/init.d/cron restart >/dev/null 2>&1 || true');
	} else {
		system('/etc/init.d/cron restart >/dev/null 2>&1 || true');
	}

	let cron_running = length(trim(run_cmd('pidof crond 2>/dev/null'))) > 0;
	out_json({
		ok: true,
		enabled: enabled,
		mode: mode,
		days: days,
		dom: dom,
		hour: hour,
		minute: minute,
		cron_running: cron_running,
		cron_line: cron_line
	});
}

if (method == 'status')
	handle_status();
else if (method == 'detect_wan')
	handle_detect_wan();
else if (method == 'verify_wan')
	handle_verify_wan();
else if (method == 'scan_wifi')
	handle_scan_wifi();
else if (method == 'apply')
	handle_apply();
else if (method == 'skip')
	handle_skip();
else if (method == 'autoreboot_get')
	handle_autoreboot_get();
else if (method == 'autoreboot_set')
	handle_autoreboot_set();
else
	out_json({ ok: false, error: 'unknown method' });
