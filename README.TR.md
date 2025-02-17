# 🔄 Yeni Mesaj İletici Telegram Botu (NMFTB)

Cloudflare Workers üzerinde inşa edilmiş güçlü bir Telegram botu, yeni mesajları otomatik olarak ileterek gelişmiş filtreleme yetenekleri sunar. [Source Code](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot/) \| [Blog Post](https://fr0stb1rd.gitlab.io/posts/New-Message-Forwarder-Telegram-Bot/) \| [Türkçe](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot/-/blob/main/README.TR.md)

## ✨ Özellikler

- 🔁 Birden fazla Telegram kanalı veya grubu arasında mesaj iletme
- 🎯 Mesajları türüne göre filtreleme (metin, fotoğraflar, videolar, belgeler, ses)
- 🔐 Güvenli izin yönetimi ve yönetici kontrolleri
- 📊 İletim istatistiklerini ve geçmişini takip etme
- 💾 İletim kurallarını JSON formatında içe/dışa aktarma
- ⚡ Cloudflare Workers ile yüksek performans
- 🆓 Cloudflare'ın ücretsiz katman limitleri içinde çalışır

# Ekran Görüntüleri

| Image 1 | Image 2 | Image 3 | Image 4 | Image 5 |
|---------|---------|---------|---------|---------|
| ![01](https://i.ibb.co/FmyFgTN/01.png) | ![02](https://i.ibb.co/1Z3v1JS/02.png) | ![03](https://i.ibb.co/hC3Y1xf/03.png) | ![04](https://i.ibb.co/7pBHQ6N/04.png) | ![05](https://i.ibb.co/PMNTD7H/05.png) |

| Image 6 | Image 7 | Image 8 | Image 9 | Image 10 |
|---------|---------|---------|---------|----------|
| ![06](https://i.ibb.co/PDHw1pZ/06.png) | ![07](https://i.ibb.co/THQsPHn/07.png) | ![08](https://i.ibb.co/gWV0vvH/08.png) | ![09](https://i.ibb.co/1rS6Fj5/09.png) | ![10](https://i.ibb.co/PgHBBW5/10.png) |

## 🛠️ Teknoloji Yığını

- **TypeScript**
- **Cloudflare Workers**
- **Cloudflare D1** (SQLite veritabanı)
- **Telegram Bot API**
- **Vitest** ile test etme

## 🚀 Başlarken

### Ön Gereksinimler

- Node.js 16 veya daha yüksek
- npm/yarn
- Cloudflare Workers hesabı
- Telegram Bot Token (bunu [@BotFather](https://t.me/botfather) üzerinden alabilirsiniz)

### Kurulum

1. Depoyu klonlayın:
   ```bash
   git clone https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot.git
   cd new-message-forwarder-telegram-bot
   npm install
   ```

2. `sample.wrangler.toml` dosyasının adını `wrangler.toml` yapın ve düzenleyin:
   ```toml
   name = "new-message-forwarder-telegram-bot"
   main = "src/index.ts"
   compatibility_date = "2024-12-18"
   compatibility_flags = ["nodejs_compat"]

   [observability]
   enabled = true

   [vars]
   TELEGRAM_BOT_USERNAME = "bot_kullanıcı_adınız"
   SERVER_URL = "https://worker-adresin.workers.dev"
   MASTER_WEBHOOK_PATH = "gizli-yolunuz"
   LOG_CHAT = "log-sohbet-id'niz"

   [[d1_databases]]
   binding = "DB"
   database_name = "forwarder"
   database_id = "veritabanı-id'niz"
   ```

3. Gizli anahtarları ayarlayın:
   ```bash
   wrangler secret put TELEGRAM_BOT_TOKEN
   wrangler secret put ADMINS # Virgülle ayrılmış yönetici Telegram ID'leri listesi
   ```

4. İşçiyi dağıtın:
   ```bash
   npm run deploy
   ```

5. Botu başlatın:
   ```bash
   curl https://worker-adresin.workers.dev/init
   ```

## 📝 Kullanım

### Bot Komutları

| Komut    | Açıklama                        |
|----------|---------------------------------|
| `/help`  | Yardım mesajını göster          |
| `/set`   | İletim kurallarını ayarla      |
| `/unset` | İletim kurallarını kaldır      |
| `/list`  | Aktif kuralları göster         |
| `/check` | Kanal detaylarını kontrol et    |
| `/export`| Kuralları JSON olarak dışa aktar|
| `/import`| Kuralları JSON'dan içe aktar   |
| `/stats` | İstatistikleri görüntüle       |
| `/id`    | Telegram kullanıcı ID'nizi al   |

### BotFather için Hazır Komut Metinleri

Botunuzu kolayca ayarlamak için aşağıdaki komut metinlerini kopyalayıp BotFather'a yapıştırabilirsiniz:

1. **Yeni bir bot oluştur:**
   ```
   /newbot
   ```

2. **Botunuzun kullanıcı adını ayarlayın:**
   ```
   BotKullaniciAdiniz
   ```

3. **Botunuzun görüntü adını ayarlayın:**
   ```
   Botunuzun Görüntü Adı
   ```

4. **Botunuz için komutları ayarlayın:**
   ```
   help - Show help message
   set - Set forwarding rules
   unset - Remove forwarding rules
   list - Show active rules
   check - Check channel details
   export - Export rules as JSON
   import - Import rules from JSON
   stats - View statistics
   id - Get your Telegram user ID
   ```

### Mesaj Türü Filtreleri

Bot, mesajları türüne göre filtreleme yeteneğine sahiptir:

- `v` - Videolar
- `p` - Fotoğraflar
- `a` - Ses dosyaları
- `d` - Belgeler
- `t` - Metin mesajları

### Örnekler

- **Bir kanaldan diğerine tüm medya türlerini iletme:**
  ```
  /set -100123456789 -100987654321 vpadt
  ```

- **Bir kanaldan birden fazla kanala fotoğrafları ve videoları iletme:**
  ```
  /set -100123456789 -100987654321,-100111222333 vp
  ```

- **Bir kanaldan diğerine yalnızca metin mesajlarını iletme:**
  ```
  /set -100123456789 -100987654321 t
  ```

- **Bir kanaldan birden fazla kanala videoları, fotoğrafları ve ses dosyalarını iletme:**
  ```
  /set -100123456789 -100987654321,-100111222333,-100333444555 vpad
  ```

## 🏗️ Proje Yapısı

```plaintext
src/
├── index.ts          # Giriş noktası ve istek işleyici
├── constants.ts      # Sabitler ve mesaj şablonları
├── types.ts          # TypeScript tür tanımları
├── database.ts       # Veritabanı işlemleri
├── telegram.ts       # Telegram API entegrasyonu
├── utils.ts          # Yardımcı fonksiyonlar
└── handlers/         # Komut ve webhook işleyicileri
    ├── index.ts     # Komutlar için ana işleyici
    ├── channelHandler.ts # Kanal ile ilgili komutları işler
    └── commandHandler.ts  # Komut işleme
```

## 🧪 Geliştirme

### Yerel ortamı ayarlama

1. Depoyu klonlayın
2. Bağımlılıkları yükleyin: `npm install`
3. [@BotFather](https://t.me/botfather) ile bir test botu oluşturun
4. `.dev.vars.example` dosyasını `.dev.vars` olarak kopyalayın ve test botu bilgilerinizi doldurun
5. Geliştirme sunucusunu başlatın: `npm run dev`

### Testleri çalıştırma

```bash
npm test
```
```bash
npm run build
```

## 📚 API Dokümantasyonu

### Veritabanı Şeması

#### İletim Kuralları Tablosu

```sql
CREATE TABLE forwarding (
   source_id INTEGER PRIMARY KEY,
   destination_ids TEXT,
   message_types TEXT
);
```

#### İstatistikler Tablosu

```sql
CREATE TABLE stats (
   source_id INTEGER PRIMARY KEY,
   total_forwards INTEGER DEFAULT 0,
   last_forward TEXT
);
```

#### Bot Tablosu

```sql
CREATE TABLE bot (
   cloudflare_requests INTEGER,
   cloudflare_last_reset_date INTEGER
);
```


### Ortam Değişkenleri

| Değişken                  | Açıklama                          |
|---------------------------|-----------------------------------|
| `TELEGRAM_BOT_TOKEN`      | Botunuzun API anahtarı           |
| `TELEGRAM_BOT_USERNAME`   | Botun kullanıcı adı               |
| `ADMINS`                  | Virgülle ayrılmış yönetici kullanıcı ID'leri listesi |
| `SERVER_URL`              | İşçinizin URL'si                 |
| `MASTER_WEBHOOK_PATH`     | Webhook için gizli yol           |
| `LOG_CHAT`                | Günlükleme için sohbet ID'si     |

## 🔒 Güvenlik

- Bot, hem kaynak hem de hedef kanallarda yönetici ayrıcalıkları gerektirir
- Yalnızca yetkili yöneticiler iletim kurallarını yönetebilir
- Webhook URL'si gizli bir yol ile korunur
- Tüm veritabanı işlemleri SQL enjeksiyonunu önlemek için parametreli

## 🐛 Sorun Giderme

Yaygın sorunlar ve çözümleri:

1. **Bot yanıt vermiyor**
   - Bot anahtarının doğru olup olmadığını kontrol edin
   - Webhook'un doğru ayarlandığını doğrulayın
   - Botun gerekli izinlere sahip olduğundan emin olun

2. **İletim başarısız oluyor**
   - Botun her iki kanalda da yönetici olduğunu doğrulayın
   - Mesaj türünün kurallarda izinli olup olmadığını kontrol edin
   - İşçi günlüklerinde hataları arayın

## 🤝 Katkıda Bulunma

Katkılar hoş karşılanır! Lütfen bir Pull Request göndermekten çekinmeyin.

1. Depoyu fork'layın
2. Özellik dalınızı oluşturun (`git checkout -b feature/AmazingFeature`)
3. Değişikliklerinizi ekleyin (`git commit -m 'Bazı Harika Eklemelerrr'`)
4. Dalınıza itme yapın (`git push origin feature/AmazingFeature`)
5. Bir Pull Request açın

## ⚠️ Uyarı

Bu bot, Telegram ile ilişkili değildir. Kendi riskiniz ve sorumluluğunuz altında kullanınız.

Bu botu kullanmaktan kaynaklanabilecek herhangi bir sorun, zarar veya sonuçtan sorumlu değilim. Bu botu kullanarak, bunu kendi takdirinize göre yaptığınızı kabul etmiş olursunuz.

## 📧 İletişim

❤️ ile yapıldı: [@fr0stb1rd](https://t.me/fr0stb1rd)

Proje Linki: [https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot](https://gitlab.com/fr0stb1rd/new-message-forwarder-telegram-bot)

## ⚖️ Lisans

![](https://www.gnu.org/graphics/gplv3-127x51.png)

Bunu dilediğiniz gibi kullanabilir, inceleyebilir, paylaşabilir ve geliştirebilirsiniz. Özellikle, [GNU Genel Kamu Lisansı](https://www.gnu.org/licenses/gpl-3.0.html) şartlarına göre, özgür Yazılım Vakfı tarafından yayımlanan, lisansın 3. versiyonunu veya (tercihinize göre) herhangi bir sonraki versiyonunu kullanarak, yeniden dağıtabilir ve/veya değiştirebilirsiniz.
