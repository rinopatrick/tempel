# GLOSARIUM — Tempel

Bahasa domain untuk secret sharing sekali-buka (burn-after-read).
Acuan visual publik: [snapshot token kanvas](docs/design/canvas-tokens.md).
Kanvas privat maintainer boleh menjadi upstream, tetapi bukan dependensi kontributor.

## Secret

Data rahasia asli milik pengirim (mis. password, API key) yang hanya pernah
ada dalam bentuk plaintext di browser pengirim dan — sesaat — di browser
penerima. Dalam aplikasi terdeploy yang tidak dimodifikasi, plaintext tidak
pernah dikirim atau disimpan sebagai plaintext di server.

## Zero-Knowledge

Batas operasional aplikasi terdeploy yang tidak dimodifikasi: server tidak
pernah menerima plaintext Secret atau Fragment Key. Klaim ini bukan janji
perlindungan terhadap server jahat/compromised yang mengubah JavaScript yang
disajikan.

## Envelope

Paket terenkripsi yang dikirim browser ke server dan disimpan server:
Ciphertext plus IV AES-GCM, tanpa plaintext dan tanpa Fragment Key.

## State

Status lifecycle sebuah Secret di server. Transisi satu arah, atomik.

| State | Arti |
|---|---|
| `Created` | Ciphertext tersimpan, belum pernah dibuka. Satu-satunya state yang bisa di-reveal. |
| `Viewable` | Jendela baca terbuka: reveal diminta dan disetujui, link belum hangus. Hanya ada di antara keputusan reveal dan burn atomik. |
| `Burned` | Link hangus karena sudah dibuka. Ciphertext dihapus. Reveal berikutnya ditolak. |
| `Expired` | Link hangus karena lewat batas waktu (TTL). Ciphertext dihapus. Reveal ditolak. |

Urutan legal: `Created → Viewable → Burned`, atau `Created → Expired`.
`Burned` dan `Expired` terminal dalam lifecycle: tidak ada transisi state
keluar dari keduanya. Tombstone terminal dapat kemudian dihapus fisik oleh
pembersihan terbatas; setelah purge, ID yang sama terlihat sebagai `Unknown`
dan mengembalikan 404. Itu bukan transisi keluar dari state terminal, melainkan
hilangnya bukti tombstone.

## Ciphertext

Hasil enkripsi Secret (AES-256-GCM, di browser pengirim) yang disimpan server.
Server hanya melihat dan menyimpan bentuk ini. Dalam aplikasi terdeploy yang
tidak dimodifikasi server tidak pernah menerima kunci, sehingga bentuk ini
tidak membuka isi Secret. Klaim itu tidak menolak server jahat yang sengaja
mengubah JavaScript yang disajikan.

## Fragment Key

Kunci dekripsi yang hidup di fragment URL (`#...`) link rahasia.
Tidak pernah terkirim ke server (fragment tidak ikut dalam HTTP request).
Penerima butuh Ciphertext (dari server) + Fragment Key (dari URL) untuk
mendekripsi secara lokal.

## Burn

Penghapusan Ciphertext di server secara atomik pada saat reveal, sehingga
link hanya bisa dibuka satu kali. Setelah Burn, Secret berstate `Burned`.
Store adalah SQLite file dengan burn atomik; memori hanya fallback dev
tanpa garansi burn lintas restart. Kontrak API tidak berubah.

## Reveal

Aksi penerima membuka link: menyatakan niat baca (`Created → Viewable`),
server mengembalikan Ciphertext lalu Burn (`Viewable → Burned`), dan browser
mendekripsi lokal dengan Fragment Key untuk menampilkan Secret sekali.
