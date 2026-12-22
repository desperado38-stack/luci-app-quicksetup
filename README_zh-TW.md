# luci-app-quicksetup

**OpenWrt / ImmortalWrt 商業級首次開機引導精靈（快速設定）**

[English](README.md) | [繁體中文](README_zh-TW.md)

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![OpenWrt](https://img.shields.io/badge/OpenWrt-23.05%20%7C%2024.10%20%7C%2025.12-00B5E2.svg)](https://openwrt.org/)

`luci-app-quicksetup` 為 OpenWrt / ImmortalWrt 帶來如同商業路由器般的 **首次開機引導精靈**——完全以原生 `ucode`、LuCI JS 與 `uhttpd`/`dnsmasq` 打造，免額外核心模組、跨架構通用（`all`）。

---

## 功能特色

- **首次開機強制引導 ＋ 自動彈出頁面（Captive Portal）**：
  - 剛還原出廠設定的路由器（`completed=0`）會自動啟用臨時 Captive Portal（`dnsmasq` ＋ `/cgi-bin/portal` 302 轉址），手機／電腦連上 Wi-Fi 自動跳轉引導精靈。
  - 首次使用時以蓋版對話框鎖定背景選單，引導走完 3 步驟後**永久關閉 Captive Portal**（`completed=1`）並開放完整 LuCI 後台。
- **三種運作模式**：
  - **路由模式（Router）**：自動偵測外網線路，支援 **PPPoE 撥號 / 動態 IP / 靜態 IP** 與即時連網驗證。
  - **有線基地台模式（AP）**：自動橋接 WAN 與 LAN、關閉 LAN DHCP，支援動態或固定管理 IP。
  - **無線中繼模式（Repeater）**：掃描附近 2.4G / 5G 無線網路，搭配 `relayd` 建立同網段中繼。
- **一鍵 Wi-Fi 設定**：
  - 快速設定 5G / 2.4G 名稱（支援雙頻合一）、WPA3-SAE / WPA2 混合加密、自動避開 DFS 雷達頻道與 `802.11r` 快速漫遊。
  - 內建首次開機 Wi-Fi 自動初始化（`quicksetup-init`），免接網路線即可用手機／筆電完成設定。
- **管理密碼與日後快速修改**：
  - 精靈內直接設定或修改 `root` 後台密碼。
  - 完成首次設定後，側邊欄保留 **「快速設定」** 入口，日後隨時可單獨修改上網方式、Wi-Fi 或密碼。

---

## 系統需求

- **OpenWrt 23.05 / 24.10** 或 **ImmortalWrt 24.10 / 25.12**（同時相容 `opkg` 與 `apk`）
- `luci-base`、`ucode`、`ucode-mod-fs`、`ucode-mod-uci`、`ucode-mod-ubus`（標準 OpenWrt LuCI 韌體皆已內建）
- 選配：`relayd`（僅使用「無線中繼模式」時需要）

---

## 安裝方式

### 方式一：直接在現有 OpenWrt 路由器安裝

```sh
sh install.sh
```

> **已設定好的路由器可安心安裝**：`install.sh` 會自動偵測是否已設定 `root` 密碼，若已設定則自動標記 `completed=1`，**絕不會**觸發首次開機 Captive Portal 影響現有網路。

安裝後登出再重新登入 LuCI，即可在左側選單看到 **「快速設定」**。

### 方式二：透過 OpenWrt SDK / Buildroot 編譯成套件

將本目錄放進 OpenWrt 編譯環境的 `package/luci-app-quicksetup`，在 `make menuconfig` 中勾選 `LuCI → Applications → luci-app-quicksetup` 即可打包。

### 移除方式

```sh
sh uninstall.sh
```

---

## 已實機驗證機型

- **CMCC RAX3000M**（MediaTek MT7981，ImmortalWrt 24.10.7）
- **ASUS RT-AX1800S V2 / RT-AX57M**（MediaTek MT7981，ImmortalWrt 25.12.2）

純腳本／`ucode`／JS 套件（`PKGARCH:=all`），理論上跨 ARM64、MIPS、x86 之 OpenWrt 機型皆可直接相容。

---

## 搭配專案

- [luci-app-meshsetup](https://github.com/desperado38-stack/luci-app-meshsetup) — OpenWrt / ImmortalWrt 一鍵式 802.11s 無線與有線混合 Mesh 組網插件

---

## 授權條款

Apache-2.0 — 詳見 [LICENSE](LICENSE)。
