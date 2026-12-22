# luci-app-quicksetup

**Commercial-Grade First-Boot Setup Wizard for OpenWrt / ImmortalWrt**

[English](README.md) | [繁體中文](README_zh-TW.md)

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![OpenWrt](https://img.shields.io/badge/OpenWrt-23.05%20%7C%2024.10%20%7C%2025.12-00B5E2.svg)](https://openwrt.org/)

`luci-app-quicksetup` brings a clean, commercial-router-style **First-Boot Setup Wizard** to OpenWrt / ImmortalWrt — built purely with native `ucode`, LuCI JS, and `uhttpd`/`dnsmasq` captive portal redirection. Zero extra kernel modules, architecture-independent (`all`).

---

## Key Features

- **First-Boot Captive Portal + Guided Modal**:
  - On a freshly reset router (`completed=0`), automatically enables a safe temporary captive portal (`dnsmasq` + `/cgi-bin/portal` HTTP 302) that redirects clients straight to the setup wizard.
  - Locks the LuCI background behind a focused modal overlay until first-time setup completes — then permanently disables the captive portal (`completed=1`) and restores full LuCI access.
- **3 Operating Modes**:
  - **Router Mode**: Automatic WAN detection (DHCP / PPPoE / Static IP) with live connectivity verification.
  - **Wired AP Mode**: Bridges WAN into LAN (`br-lan`), disables LAN DHCP, supports DHCP or static management IP.
  - **Wireless Repeater Mode**: Scans nearby 2.4G / 5G Wi-Fi networks and configures same-subnet `relayd` repeating (when `relayd` is installed).
- **One-Click Wi-Fi Setup**:
  - Configure 5G / 2.4G SSIDs (or Smart Connect dual-band merge), WPA3-SAE / WPA2-PSK mixed encryption, DFS radar channel avoidance, and `802.11r` fast roaming.
  - Auto-initializes Wi-Fi on first boot (`quicksetup-init`) so phones/laptops can connect immediately without an Ethernet cable.
- **Admin Password & Re-entry**:
  - Set or update the `root` password directly in the wizard.
  - After completion, remains accessible in the LuCI sidebar as **Quick Setup (快速設定)** for quick changes to WAN, Wi-Fi, or password anytime.

---

## Requirements

- **OpenWrt 23.05 / 24.10** or **ImmortalWrt 24.10 / 25.12** (works with both `opkg` and `apk`)
- `luci-base`, `ucode`, `ucode-mod-fs`, `ucode-mod-uci`, `ucode-mod-ubus` (pre-installed on standard OpenWrt LuCI builds)
- Optional: `relayd` (only needed if using Wireless Repeater mode)

---

## Installation

### Method 1: Install directly on an existing OpenWrt router

```sh
sh install.sh
```

> **Safe on configured routers**: If a `root` password is already set, `install.sh` automatically sets `completed=1` so the first-boot captive portal will **not** interfere with your live network.

Log out and log back into LuCI, then open **Quick Setup (快速設定)** in the sidebar.

### Method 2: Build with OpenWrt SDK / Buildroot

Copy this directory into `package/luci-app-quicksetup` in your OpenWrt buildroot and select `LuCI → Applications → luci-app-quicksetup` in `make menuconfig`.

### Uninstall

```sh
sh uninstall.sh
```

---

## Verified Hardware

- **CMCC RAX3000M** (MediaTek MT7981, ImmortalWrt 24.10.7)
- **ASUS RT-AX1800S V2 / RT-AX57M** (MediaTek MT7981, ImmortalWrt 25.12.2)

Pure script / `ucode` / JS package (`PKGARCH:=all`) — expected to work across ARM64, MIPS, and x86 OpenWrt devices.

---

## Companion Project

- [luci-app-meshsetup](https://github.com/desperado38-stack/luci-app-meshsetup) — One-Click 802.11s Wireless & Hybrid Mesh Onboarding for OpenWrt (WPS 2s Hold + 6-Digit PIN + Offline Code)

---

## License

Apache-2.0 — see [LICENSE](LICENSE).
