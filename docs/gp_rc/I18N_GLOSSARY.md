# 2048 Arena — 24-Language Game Glossary & Localization Spec

> **Localization Quality Disclosure**: Initial 18-language expansion (beyond the existing 6 languages `zh`, `zh-TW`, `en`, `ja`, `ko`, `es`) was authored programmatically using a unified game glossary and verified for 100% key parity, placeholder integrity, HTML/XSS safety, and RTL board isolation. **Native-speaker linguistic review** is recommended for the 18 newly added languages prior to final global featuring.

## Supported Languages (24 Total)

| # | Code | Native Name | HTML `lang` | Dir | Pack Type |
|---:|---|---|---|---|---|
| 1 | `en` | English | `en` | `ltr` | Inline (`js/i18n.js`) |
| 2 | `zh` | 简体中文 | `zh-CN` | `ltr` | Inline (`js/i18n.js`) |
| 3 | `zh-TW` | 繁體中文 | `zh-TW` | `ltr` | Inline (`js/i18n.js`) |
| 4 | `ja` | 日本語 | `ja` | `ltr` | Inline (`js/i18n.js`) |
| 5 | `ko` | 한국어 | `ko` | `ltr` | Inline (`js/i18n.js`) |
| 6 | `es` | Español | `es` | `ltr` | Inline (`js/i18n.js`) |
| 7 | `fr` | Français | `fr` | `ltr` | Lazy Offline (`js/locales/fr.json`) |
| 8 | `de` | Deutsch | `de` | `ltr` | Lazy Offline (`js/locales/de.json`) |
| 9 | `pt` | Português | `pt` | `ltr` | Lazy Offline (`js/locales/pt.json`) |
| 10 | `pt-BR` | Português (Brasil) | `pt-BR` | `ltr` | Lazy Offline (`js/locales/pt-BR.json`) |
| 11 | `ru` | Русский | `ru` | `ltr` | Lazy Offline (`js/locales/ru.json`) |
| 12 | `ar` | العربية | `ar` | **rtl** | Lazy Offline (`js/locales/ar.json`) |
| 13 | `he` | עברית | `he` | **rtl** | Lazy Offline (`js/locales/he.json`) |
| 14 | `hi` | हिन्दी | `hi` | `ltr` | Lazy Offline (`js/locales/hi.json`) |
| 15 | `id` | Bahasa Indonesia | `id` | `ltr` | Lazy Offline (`js/locales/id.json`) |
| 16 | `vi` | Tiếng Việt | `vi` | `ltr` | Lazy Offline (`js/locales/vi.json`) |
| 17 | `th` | ไทย | `th` | `ltr` | Lazy Offline (`js/locales/th.json`) |
| 18 | `tr` | Türkçe | `tr` | `ltr` | Lazy Offline (`js/locales/tr.json`) |
| 19 | `it` | Italiano | `it` | `ltr` | Lazy Offline (`js/locales/it.json`) |
| 20 | `nl` | Nederlands | `nl` | `ltr` | Lazy Offline (`js/locales/nl.json`) |
| 21 | `pl` | Polski | `pl` | `ltr` | Lazy Offline (`js/locales/pl.json`) |
| 22 | `uk` | Українська | `uk` | `ltr` | Lazy Offline (`js/locales/uk.json`) |
| 23 | `ms` | Bahasa Melayu | `ms` | `ltr` | Lazy Offline (`js/locales/ms.json`) |
| 24 | `sv` | Svenska | `sv` | `ltr` | Lazy Offline (`js/locales/sv.json`) |

## Core 14-Term Game Glossary

| Lang | Score | Best Score | Max Tile | New Game | Undo | Hint | Save | Share | Rank | Seed | Replay | Expedition | AI Lab | Settings |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `en` | Score | Best Score | Max Tile | New Game | Undo | Hint | Save | Share | Rank | Seed | Replay | Expedition | AI Lab | Settings |
| `zh` | 分数 | 最高分 | 最大块 | 新游戏 | 撤销 | 提示 | 存档 | 分享 | 排行 | 种子 | 回放 | 远征 | AI 实验室 | 设置 |
| `zh-TW` | 分數 | 最高分 | 最大塊 | 新遊戲 | 撤銷 | 提示 | 存檔 | 分享 | 排行 | 種子 | 重播 | 遠征 | AI 實驗室 | 設定 |
| `ja` | スコア | ベスト | 最大タイル | 新規ゲーム | 戻す | ヒント | 保存 | 共有 | 順位 | シード | リプレイ | 遠征 | AIラボ | 設定 |
| `ko` | 점수 | 최고 점수 | 최대 타일 | 새 게임 | 되돌리기 | 힌트 | 저장 | 공유 | 순위 | 시드 | 리플레이 | 원정 | AI 연구소 | 설정 |
| `es` | Puntuación | Récord | Ficha Máx | Nueva Partida | Deshacer | Pista | Guardar | Compartir | Rango | Semilla | Repetición | Expedición | Lab IA | Ajustes |
| `fr` | Score | Meilleur | Tuile Max | Nouvelle Partie | Annuler | Indice | Sauvegarder | Partager | Classement | Graine | Replay | Expédition | Labo IA | Paramètres |
| `de` | Punkte | Rekord | Max-Kachel | Neues Spiel | Rückgängig | Tipp | Speichern | Teilen | Rang | Seed | Replay | Expedition | KI-Labor | Einstellungen |
| `pt` | Pontuação | Recorde | Bloco Máx | Novo Jogo | Desfazer | Dica | Guardar | Partilhar | Ranking | Semente | Repetição | Expedição | Lab IA | Definições |
| `pt-BR` | Pontuação | Recorde | Bloco Máx | Novo Jogo | Desfazer | Dica | Salvar | Compartilhar | Ranking | Semente | Replay | Expedição | Lab IA | Configurações |
| `ru` | Счёт | Рекорд | Макс. плитка | Новая игра | Отмена | Подсказка | Сохранить | Поделиться | Рейтинг | Сид | Повтор | Экспедиция | ИИ-лаб | Настройки |
| `ar` | النتيجة | أفضل نتيجة | أكبر بلاطة | لعبة جديدة | تراجع | تلميح | حفظ | مشاركة | الترتيب | البذرة | إعادة | الرحلة | مختبر الذكاء | الإعدادات |
| `he` | ניקוד | שיא | אריח מרבי | משחק חדש | ביטול | רמז | שמירה | שיתוף | דירוג | זרע | שידור חוזר | מסע | מעבדת AI | הגדרות |
| `hi` | स्कोर | सर्वश्रेष्ठ | अधिकतम टाइल | नया गेम | पूर्ववत | संकेत | सहेजें | साझा करें | रैंक | सीड | रीप्ले | अभियान | AI लैब | सेटिंग्स |
| `id` | Skor | Skor Terbaik | Ubin Maks | Game Baru | Urungkan | Petunjuk | Simpan | Bagikan | Peringkat | Benih | Tayangan Ulang | Ekspedisi | Lab AI | Pengaturan |
| `vi` | Điểm | Điểm cao nhất | Ô lớn nhất | Ván mới | Hoàn tác | Gợi ý | Lưu | Chia sẻ | Xếp hạng | Hạt giống | Phát lại | Viễn chinh | Phòng AI | Cài đặt |
| `th` | คะแนน | คะแนนสูงสุด | ไทล์สูงสุด | เกมใหม่ | ย้อนกลับ | คำใบ้ | บันทึก | แชร์ | อันดับ | ซีด | รีเพลย์ | การผจญภัย | ห้องทดลอง AI | การตั้งค่า |
| `tr` | Puan | En İyi Puan | Maks. Kare | Yeni Oyun | Geri Al | İpucu | Kaydet | Paylaş | Sıralama | Tohum | Tekrar | Sefer | YZ Lab | Ayarlar |
| `it` | Punteggio | Record | Tessera Max | Nuova Partita | Annulla | Suggerimento | Salva | Condividi | Classifica | Seme | Replay | Spedizione | Lab IA | Impostazioni |
| `nl` | Score | Beste Score | Max Tegel | Nieuw Spel | Ongedaan maken | Hint | Opslaan | Delen | Ranglijst | Seed | Herhaling | Expeditie | AI-lab | Instellingen |
| `pl` | Wynik | Najlepszy | Maks. kafelek | Nowa gra | Cofnij | Podpowiedź | Zapisz | Udostępnij | Ranking | Ziarno | Powtórka | Ekspedycja | Lab AI | Ustawienia |
| `uk` | Рахунок | Рекорд | Макс. плитка | Нова гра | Скасувати | Підказка | Зберегти | Поділитися | Рейтинг | Сід | Повтор | Експедиція | ШІ-лаб | Налаштування |
| `ms` | Skor | Skor Terbaik | Jubin Maks | Permainan Baharu | Buat Asal | Petunjuk | Simpan | Kongsi | Kedudukan | Benih | Ulang Tayang | Ekspedisi | Makmal AI | Tetapan |
| `sv` | Poäng | Bästa Poäng | Max Bricka | Nytt Spel | Ångra | Tips | Spara | Dela | Ranking | Frö | Repris | Expedition | AI-labb | Inställningar |

## RTL Policy (`ar`, `he`)
- Setting `ar` or `he` sets `<html lang="..." dir="rtl">`.
- All 2048 game boards (`.board`, `#board`, `.h4-grid`, `.h4-board-wrap`, `.h4-dpad`, `.tile`, `.h4-cell`) and seeds/code blocks enforce `direction: ltr !important; unicode-bidi: isolate;` so tile positions, numbers, and swipe directions are never mirrored.
