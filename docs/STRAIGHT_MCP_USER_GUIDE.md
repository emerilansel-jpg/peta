# Straight.ltd MCP Integration Guide (For Clients)

Hubungkan AI agent Anda (**Claude Desktop**, **Cursor**, **Windsurf**, **Antigravity**, **OpenBot / OpenCode**, atau script HTTP custom) langsung ke akun **Straight.ltd** Anda lewat **Remote Streamable HTTP MCP** yang aman.

---

## Mengapa Pakai Personal Access Token (PAT), Bukan Password?

* **Jangan pernah menaruh password login Straight** di file config AI (`claude_desktop_config.json`, `mcp.json`, atau `opencode.json`) yang disimpan plaintext.
* Di dashboard **Straight.ltd -> MCP & API (`/mcp`)**, Anda dapat membuat **Personal Access Token (`str_live_...`)**:
  * **SHA-256 Hashed:** Token asli hanya muncul 1 kali saat dibuat; server hanya menyimpan hash SHA-256-nya.
  * **Scoped Access:** Pilih **`read_only`** (cek saldo, monitor order & proofs, riset Ranking Forum, AI Visibility, draft AI — aman dari pemotongan kredit) atau **`full_access`** (bisa place/pause/cancel/perbaiki URL order & balas tiket).
  * **Revoke 1 Klik & Expiration:** Cabut token kapan saja tanpa mengubah password akun Straight Anda, dan atur masa berlaku (`30` / `90` / `180` / `365` hari).
  * **Preview-First Safety:** Seluruh tool yang membelanjakan saldo atau memodifikasi order selalu berjalan sebagai **dry-run preview** dulu dan menolak eksekusi kecuali parameter `confirm: true` dikirim eksplisit.

---

## Endpoint Resmi

* **URL Remote MCP (Streamable HTTP):** `https://www.straight.ltd/api/mcp`
* **Header Autentikasi:** `Authorization: Bearer str_live_...`
* *(Fallback langsung Edge Function bila dibutuhkan: `https://yorlsgzsawchpeeazcvi.supabase.co/functions/v1/straight-mcp`)*

---

## Langkah Setup Cepat (2 Menit)

1. Login ke dashboard Straight.ltd dan buka menu **MCP & API** (`/mcp`).
2. Isi label perangkat/agent (mis. `"Claude Desktop - Laptop"`), pilih scope (`read_only` atau `full_access`) dan masa berlaku (`90 days` direkomendasikan), lalu klik **Generate secret token**.
3. **Salin token `str_live_...` langsung saat muncul** (tidak bisa dilihat ulang setelah jendela ditutup).
4. Tempel konfigurasi client Anda di bawah ini.

### A. Antigravity (`~/.gemini/config/mcp_config.json`)
```json
{
  "mcpServers": {
    "straight-client": {
      "url": "https://www.straight.ltd/api/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_STRAIGHT_MCP_TOKEN"
      }
    }
  }
}
```

### B. OpenBot / OpenCode (`opencode.json` atau Settings -> MCP Servers)
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "straight-client": {
        "type": "remote",
        "url": "https://www.straight.ltd/api/mcp",
        "enabled": true,
        "headers": {
          "Authorization": "Bearer YOUR_STRAIGHT_MCP_TOKEN"
        }
      }
    }
  }
}
```

### C. Claude Desktop (`claude_desktop_config.json`)
Gunakan jembatan stdio ringan `mcp-remote` (membutuhkan Node.js 18+):
```json
{
  "mcpServers": {
    "straight-client": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://www.straight.ltd/api/mcp",
        "--header",
        "Authorization: Bearer YOUR_STRAIGHT_MCP_TOKEN"
      ]
    }
  }
}
```

### D. Cursor / Windsurf (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "straight-client": {
      "url": "https://www.straight.ltd/api/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_STRAIGHT_MCP_TOKEN"
      }
    }
  }
}
```

### E. Uji Coba via Terminal (`curl`)
```bash
curl -sS -X POST "https://www.straight.ltd/api/mcp" \
  -H "Authorization: Bearer YOUR_STRAIGHT_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

---

## Daftar Tool & Scope

| Tool | Scope | Fungsi |
|---|---|---|
| `straight_client_status` | `read_only` | Cek identitas akun, scope token, saldo USD, dan jumlah order aktif |
| `straight_get_balance_and_transactions` | `read_only` | Riwayat transaksi kredit (`spend`/`topup`/`refund`/`adjust`) & top-up PayPal |
| `straight_list_services_and_pricing` | `read_only` | Katalog layanan aktif, pricing matrix, paket reseller, & kalkulasi estimasi |
| `straight_research_ranking_forum` | `read_only` | Riset keyword ideas, Google SERP forum threads, & AI Overview citation check |
| `straight_generate_comment_draft` | `read_only` | Draft komentar natural lewat AI Straight (gratis, tanpa order) |
| `straight_my_orders` | `read_only` | Daftar order milik Anda beserta status kesehatan URL (`is_broken_url`) |
| `straight_get_my_order_detail` | `read_only` | Detail order lengkap, delivery proofs, refund preview, & pesan tiket |
| `straight_my_reviews` | `read_only` | Daftar review & reward kredit USD yang diperoleh |
| `straight_my_tickets` | `read_only` / `full_access` | `list`/`view` read-only; `reply` wajib `full_access` + `confirm=true` |
| `straight_my_feature_requests` | `read_only` / `full_access` | `list` read-only; `submit` wajib `full_access` + `confirm=true` |
| `straight_place_service_order` | `full_access` | Buat order layanan dinamis (`google_maps_review`, `clutch_review`, dll.) — dry-run preview sebelum `confirm=true` |
| `straight_place_forum_order` | `full_access` | Buat order komentar forum/Reddit (termasuk auto-screening Reddit) — dry-run preview sebelum `confirm=true` |
| `straight_place_upvote_or_reseller_order` | `full_access` | Buat order upvote atau reseller package — dry-run preview sebelum `confirm=true` |
| `straight_manage_my_order` | `full_access` | Pause, resume, cancel (refund), atau ganti target URL rusak (`410`/`404`) — dry-run preview sebelum `confirm=true` |
