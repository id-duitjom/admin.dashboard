# Ambiyat Terminal — versi awal 0.1

Web app peribadi untuk membuka terminal Linux dan fail sebenar melalui browser telefon. Keyboard iPhone kekal digunakan; bar tambahan menyediakan Esc, Tab, Ctrl, anak panah dan shortcut nano. Terminal menggunakan xterm.js + node-pty, Express dan WebSocket.

## Apa yang sudah dibina

- Login satu pemilik menggunakan kata laluan, cookie HttpOnly dan sesi 8 jam.
- Bash dalam PTY sebenar: program interaktif seperti nano dan sudo boleh menerima input.
- Fail dan folder sebenar: senarai, navigasi, bina fail/folder, buka dan simpan teks sehingga 1 MB.
- Editor memeriksa perubahan luaran sebelum simpan supaya tidak terus menimpa fail yang diubah oleh nano.
- Tema gelap/cerah, reka letak telefon dan penyesuaian visualViewport apabila keyboard muncul.
- Bar Ctrl satu kali: tekan Ctrl, kemudian huruf. Shortcut terus ^C, ^O, ^X, ^D.
- Tampal melalui kotak teks menggunakan menu Paste iPhone.
- Manifest web untuk paparan standalone apabila ditambah pada Home Screen.

Ini versi peribadi, bukan platform pendaftaran ramai pengguna. Ia menjalankan arahan sebagai pengguna Linux yang memulakan server. Ia bukan sandbox: terminal boleh mengakses semua fail/kebenaran pengguna itu, termasuk sudo jika dibenarkan. Batas folder panel Fail tidak menyekat shell. Gunakan pada server peribadi khusus, bukan untuk pengguna yang tidak dipercayai.

## 1. Semak server dahulu

Jalankan dalam SSH server, bukan terminal tempatan iPhone:

```sh
cat /etc/os-release
whoami
uname -m
```

Panduan ini mensasarkan Ubuntu 24.04 LTS dengan pengguna `ubuntu`. Jika hasil menunjukkan Amazon Linux, arahan apt ini tidak terpakai. Jangan pasang pakej Ubuntu ke Amazon Linux; gunakan instance Ubuntu berasingan atau sesuaikan pemasangan.

## 2. Sediakan Ubuntu dan Node.js

```sh
sudo apt update
sudo apt install -y curl ca-certificates build-essential python3 git nano unzip tmux
```

Perlu Node.js 22 atau lebih baharu. Semak dahulu:

```sh
node -v
npm -v
```

Jika Node.js belum dipasang atau terlalu lama, pemasangan NodeSource 22:

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
less /tmp/nodesource_setup.sh
sudo -E bash /tmp/nodesource_setup.sh
sudo apt install -y nodejs
node -v
npm -v
```

`q` untuk keluar dari less. Semak skrip sebelum menjalankannya. NodeSource ialah repositori pakej pihak ketiga.

## 3. Pindahkan dan buka projek

Muat turun `Ambiyat-Terminal-Starter.zip`, kemudian upload ke folder home Ubuntu menggunakan fungsi SFTP dalam aplikasi SSH. Boleh juga masukkan sumber ini ke repository GitHub sendiri dan clone repository itu. Pakej ini belum dipush ke mana-mana repository.

Jika ZIP berada dalam `/home/ubuntu`:

```sh
cd ~
unzip Ambiyat-Terminal-Starter.zip
cd ~/ambiyat-terminal
npm ci
cp .env.example .env
chmod 600 .env
nano .env
```

Jika npm baharu memaklumkan install script node-pty disekat, baca makluman npm dan benarkan build package node-pty yang diperlukan. Kebergantungan kompilasi sudah dipasang pada langkah 2.

Tetapan untuk akses melalui domain (ganti domain dengan domain awak):

```dotenv
APP_PASSWORD="GANTI_DENGAN_KATA_LALUAN_PANJANG_YANG_UNIK"
APP_ORIGIN=https://terminal.domainawak.com
PORT=3000
WORKSPACE_ROOT=/home/ubuntu
```

Gunakan kata laluan minimum 16 aksara. Jangan kongsi `.env` atau push ke Git. APP_ORIGIN mesti sama tepat dengan alamat dalam Safari, tanpa slash hujung. Untuk kata laluan dengan aksara khas, gunakan petikan yang sesuai dalam fail .env.

Simpan nano: Ctrl+O, Enter, Ctrl+X.

Uji pemasangan:

```sh
npm test
npm start
```

Server mendengar pada `127.0.0.1:3000`. Ini disengajakan; ia tidak boleh dibuka terus menggunakan IP awam. Untuk Safari gunakan domain HTTPS dan reverse proxy di langkah 5. Untuk ujian komputer melalui SSH tunnel, gunakan APP_ORIGIN=http://localhost:3000 dan `ssh -L 3000:127.0.0.1:3000 ubuntu@HOST_SERVER`, kemudian buka http://localhost:3000 di komputer tersebut.

## 4. Hidupkan secara berterusan

Hentikan `npm start` dengan Ctrl+C. Fail service disediakan untuk pengguna ubuntu dan laluan /home/ubuntu/ambiyat-terminal. Jika username/laluan berbeza, edit fail itu dahulu. Pastikan `command -v node` ialah `/usr/bin/node`, atau ubah ExecStart.

```sh
sudo cp deploy/ambiyat.service /etc/systemd/system/ambiyat.service
sudo systemctl daemon-reload
sudo systemctl enable --now ambiyat
sudo systemctl status ambiyat
```

Log dan restart selepas tukar .env/kod:

```sh
sudo journalctl -u ambiyat -n 50 --no-pager
sudo systemctl restart ambiyat
```

Jangan jalankan `sudo npm start`. Aplikasi menolak proses root. Service sengaja tidak menggunakan NoNewPrivileges kerana terminal ini perlu menyokong sudo mengikut polisi pengguna Ubuntu.

## 5. Buka melalui Safari dengan HTTPS

Perlu subdomain milik awak, contohnya terminal.domainawak.com. Tambah DNS A record yang menunjuk kepada IP awam server. Jangan salin AAAA record jika IPv6 tidak dikonfigurasi. Pada EC2 Security Group, benarkan TCP 80 dan 443 untuk website; hadkan SSH 22 kepada IP awak. Port 3000 tidak perlu dibuka. Ini belum dilakukan secara automatik oleh pakej.

Pasang Caddy mengikut https://caddyserver.com/docs/install#debian-ubuntu-raspbian . Pada server Ubuntu yang menyediakan pakej Caddy melalui apt, boleh guna:

```sh
sudo apt update
sudo apt install -y caddy
sudo nano /etc/caddy/Caddyfile
```

Pada server baharu yang khusus untuk projek ini, isi:

```caddyfile
terminal.domainawak.com {
    reverse_proxy 127.0.0.1:3000
}
```

Jika Caddy sudah menjalankan website lain, TAMBAH blok domain ini; jangan padam konfigurasi sedia ada. Pastikan tiada Nginx/Apache lain mengambil port 80/443. Jika sudah ada reverse proxy, gunakan konfigurasi setara yang menyokong WebSocket dan mengekalkan Host serta Origin.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy mendapatkan sijil HTTPS apabila DNS dan port telah betul. Buka `https://terminal.domainawak.com` dalam Safari. Login dengan APP_PASSWORD. Untuk ikon Home Screen: Share → Add to Home Screen. Manifest tidak menjadikan terminal ini offline; server dan internet masih diperlukan.

## 6. Cuba dari iPhone

Tekan terminal atau butang Keyboard untuk membuka keyboard asal iPhone.

```sh
pwd
mkdir -p ~/projek-pertama
cd ~/projek-pertama
touch example.txt
nano example.txt
```

Dalam nano:

1. Taip dengan keyboard iPhone, atau tekan Tampal → tekan lama kotak → Paste → Hantar teks.
2. Tekan `^O Simpan`, kemudian Return pada keyboard iPhone.
3. Tekan `^X Keluar`.
4. Buka tab Fail, masuk folder projek-pertama, buka example.txt.
5. Edit dan tekan Simpan. Semak dari terminal dengan `cat example.txt`.

Bar kekunci:

| Butang | Fungsi |
|---|---|
| Esc | Hantar Escape |
| Tab | Autocomplete / Tab |
| Ctrl kemudian huruf | Kombinasi Ctrl sekali, contohnya Ctrl+L |
| ^C | Interrupt program semasa |
| ^O | Write Out dalam nano |
| ^X | Keluar nano |
| ^D | EOF; boleh menutup shell pada prompt kosong |
| Anak panah | Gerak kursor atau sejarah arahan |
| Tampal | Kotak tampal yang serasi dengan menu iPhone |

Konteks program menentukan fungsi Ctrl. ^O tidak menyimpan editor web; gunakan butang Simpan untuk editor web. Teks tampal yang mengandungi newline boleh menjalankan arahan. Semak teks sebelum Hantar.

## 7. Alat tambahan yang awak mahukan

Web app memberi terminal sebenar, tetapi pakej mesti dipasang pada server. Git, npm dan nano tersedia selepas langkah 2. `git push` masih memerlukan SSH key atau kelayakan GitHub sendiri; aplikasi ini tidak menambah kelayakan secara automatik.

Untuk pemasangan npm global milik pengguna (Node daripada apt, bukan nvm):

```sh
mkdir -p ~/.local
npm config set prefix "$HOME/.local"
printf '\nexport PATH="$HOME/.local/bin:$PATH"\n' >> ~/.profile
. ~/.profile
npm install -g pnpm yarn wrangler
pnpm --version
yarn --version
wrangler --version
```

Nama pakej Wrangler ialah `wrangler`, bukan `wrangler@cloudflare`. Login Cloudflare memerlukan proses pengesahan sendiri; callback login browser mungkin memerlukan SSH tunnel apabila CLI berjalan pada server jauh. Jangan masukkan token dalam source code.

Untuk klien SQL pada Ubuntu:

```sh
sudo apt install -y sqlite3 postgresql-client default-mysql-client
```

Klien SQL tidak mencipta database remote secara automatik; masukkan host dan kelayakan database sendiri. MCP juga memerlukan pakej server yang dipilih dan klien MCP. Ia bukan satu pakej universal bernama `mcp`.

Untuk Docker pada Ubuntu baru (pakej distro):

```sh
sudo apt install -y docker.io
sudo systemctl enable --now docker
sudo docker run --rm hello-world
```

Gunakan `sudo docker ...` dahulu. Jangan campur pemasangan ini dengan Docker CE sedia ada. Sokongan daemon Docker bergantung pada server/VM sebenar; sesetengah hosting container tidak membenarkannya.

## Had versi awal

- Bukan multi-user, bukan OS telefon dan bukan hosting statik. GitHub Pages tidak boleh menjalankan backend ini.
- Tiada penyimpanan sesi terminal selepas WebSocket terputus. iOS boleh menghentikan sambungan bila aplikasi masuk background. Untuk kerja panjang, jalankan `tmux new -A -s ambiyat`, kemudian sambung semula dan ulang arahan tersebut. Logout memutuskan shell web; proses tmux boleh terus berjalan.
- Sesi login hilang selepas server restart. Maksimum 4 terminal bagi satu sesi login.
- Editor teks biasa, bukan Monaco/VS Code; belum ada syntax highlighting, upload/download, rename atau delete dalam UI. Operasi lain boleh melalui terminal.
- Panel Fail bermula di WORKSPACE_ROOT; `cd` dalam shell tidak mengubah panel secara automatik. Tekan Muat semula untuk fail baharu.
- Lindungan konflik simpan ialah best-effort; jangan sunting fail sama serentak dalam banyak editor. Fail UTF-8 teks disokong, bukan fail binari.
- Keyboard sebenar iPhone belum diuji pada peranti fizikal. Perlu semak selepas deploy HTTPS: keyboard kekal terbuka ketika tekan bar, Ctrl+O/Enter/Ctrl+X dalam nano, orientasi dan paste berbilang baris.

## Struktur

- server.mjs: login, sesi, API fail dan sambungan PTY.
- public/: antaramuka, tema dan bar kekunci.
- tests/workspace.test.mjs: ujian integrasi login, PTY sebenar, fail, konflik dan logout.
- deploy/: templat service Ubuntu dan Caddy.

## Rujukan

- https://xtermjs.org/docs/
- https://github.com/microsoft/node-pty
- https://github.com/nodesource/distributions
- https://caddyserver.com/docs/quick-starts/reverse-proxy
