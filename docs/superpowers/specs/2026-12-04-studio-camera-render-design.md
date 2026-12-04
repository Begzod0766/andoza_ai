# Studio: kamera burchaklari va «Render» tugmasi — dizayn

Sana: 2026-12-04. Holat: **egasi tanladi (2026-12-04): 6 → A, 6b → 6b-2 (hozir qo'shamiz), 7 → A.**

## Qaror

| Band | Tanlov |
|---|---|
| 6. Kamera burchaklari | **A** — kamera ro'yxatida «Ko'rinish» guruhi + ⟲ tugma |
| 6b. Xohlagan tarafdan rasm | **6b-2** — «Shu ko'rinishni rasmga olish», hozir |
| 7. Render nomi | **A** — «✨ AI rasm · kredit» (360) va «📷 Rasmga olish» (bepul kadr) |

### 6b-2 qanday (mening qarorlarim, egasi tekshiradi)

- Joyi: kamera ro'yxatining «Rasm uchun» guruhida birinchi qator **«📷 Shu ko'rinishni rasmga olish»** — yangi doimiy tugma yo'q (B3).
  Ko'rinish burchagi tanlangan yoki barmoq bilan surilgan erkin 3D kadrini oladi.
- Bosilganda `ViewStillSheet` ochiladi: 9:16 / 16:9 tanlovi, gorizontal burchak saqlanadi (`verticalFovFor`), bepul, AI emas.
- Fayl nomi: `<xona>-view-<shakl>.png` (`cam<n>` o'rniga `view`).
- 1–4 burchak kameralar va 360 o'zgarmaydi.
- i18n: `studio.lib.camera.shu_korinish` — uz «Shu ko'rinishni rasmga olish», ru «Снимок этого вида», en «Take a picture of this view».
- Test: bosilganda AI so'rov ketmaydi, kadr joriy kamera holatidan olinadi, fayl nomi `view`.
Manba: testerlar guruhi, 6 va 7-bandlar (skrinshotlar `my_bot/docs/handoff/fourtinity-bugs/366110.jpg`, `367545.jpg`).

## Nima uchun

- **6.** Yangi foydalanuvchiga 3D xonani barmoq bilan aylantirib kerakli burchakni topish qiyin. Tester tayyor
  burchaklar (umumiy, old devor, chap devor, o'ng devor, yuqoridan) va «boshlang'ich holatga qaytarish» tugmasini so'ragan.
  Qo'shimcha fikr: «kamera bitta 360 bo'lib qolsin, xohlagan tarafdan rasmga olsin».
- **7.** Yuqori chapdagi ko'k «Render» tugmasi nima qilishi tushunarsiz: jargon, narxi ko'rinmaydi.

## Hozirgi holat (kod)

| Narsa | Qayerda | Qanday ishlaydi |
|---|---|---|
| Erkin 3D ko'rinish | `ThreeDPage.tsx`, `CameraControls.tsx`, `useCanvasFraming` | OrbitControls: aylantirish, pinch-zoom, ikki barmoq bilan surish. Xona ramkasi `presetVersion` oshganda qaytadi. |
| Boshlang'ich holatga qaytish | `useThreeDKeyboardShortcuts` (Home tugmasi), bo'sh joyga ikki marta bosish | **Bor, lekin yashirin**: telefonda tugma yo'q. |
| Devorga burilish | `wallFocusStore.requestTurn` + `lib/wallFraming.ts` | Faqat dizayn panelidagi devor chiplaridan (A, B… devor). 35° yuqoridan, devor kadrning ~70 %. |
| Yuqoridan ko'rinish | — | 2026-09 da olib tashlangan (`0cdc64710`); `preset` doim `'corner'`. Ko'chirish rejimida telefonda yuqoridan kamera bor (`7e4b7cee6`). |
| Kamera tugmasi | `CanvasButtons.CameraButton`, telefonda `PhoneTopTools` (sarlavhada), ro'yxat `CameraList` | Ro'yxat: **360** (xona o'rtasidan, atrofga qarash) + **1–4-kamera** (burchakdan, qotirilgan). |
| «Render» (360) | `CameraBar` → `RenderSheet` | AI fotorealistik rasm, **kredit sarflaydi**. Varaq ochilganda hech narsa boshlanmaydi; ichidagi «Render qilish» boshlaydi (#365). |
| «Render» (1–4-kamera) | `CameraBar` → `requestViewCapture` → `ViewStillSheet` | Oddiy 3D skrinshot (9:16 / 16:9), **bepul**, AI emas. Lekin tugma xuddi shu «Render» deb yozilgan. |

Muhim topilma: bitta «Render» so'zi ikki xil narsa — pullik AI rasm va bepul skrinshot. 7-bandning asosiy sababi shu.

## Cheklovlar

- Telefon (375 px, `useCompactStudio()`) asosiy; desktop ham ishlaydi. Tegish nuqtasi ≥ 44 px.
- 2026-12-01 tugmalar joylashuvi (PR #428) saqlanadi: kamera/AI/qulf sarlavhada, Render va galereya sarlavha ostidagi qatorda,
  bosqich va undo pastda. Egasining «B3» qarori: 3D ustida ikkinchi doimiy tugmalar qatori yo'q.
- 360 va 1–4 qotirilgan kameralar o'zgarmaydi (saqlangan renderlar, kadrlar ularga bog'liq).
- `data-tour` nishonlari noyob qoladi (camera, lock…); tur qadamlari buzilmaydi.
- uz/ru/en matnlar, faqat ikonli tugmaga `aria-label`.
- Render tugmasini bosish testda ham AI so'rov yubormasligi kerak (QA qoidasi: pullik tugmalarni bosmang).

## 6. Kamera burchaklari — variantlar

Hamma variantda «burchak» = erkin 3D kamerani silliq burish (mavjud `CameraAnimator`), keyin foydalanuvchi barmoq bilan
davom ettira oladi. «Rasm uchun» kameralar (360, 1–4) alohida qoladi.

**«Old / chap / o'ng» nimaga nisbatan:** xonada «old» yo'q, shuning uchun **«Old devor» = boshlang'ich (Umumiy) ko'rinish
qaragan devor**, chap/o'ng shundan. L shaklli xonada — normali shu yo'nalishga eng yaqin, eng uzun devor. (Mening tavsiyam;
muqobil — devorlarni A/B/C/D nomi bilan ko'rsatish, lekin tester aynan old/chap/o'ng so'ragan.)

**«Yuqoridan»:** tepadan pastga (deyarli 90°), shift va yuqori devorlar kesiladi (diorama/cutaway mavjud mantig'i), xona
butun ko'rinadi. Faqat ko'rinish; rejalashtirish rejimi emas.

| | A. Kamera ro'yxatida «Ko'rinish» guruhi + ⟲ tugma (**tavsiya**) | B. Pastki chiplar qatori | C. Ko'rinish kubigi |
|---|---|---|---|
| Qanday | Mavjud kamera tugmasi ochadigan ro'yxat ikki guruhga bo'linadi: **Ko'rinish** (Umumiy, Old devor, Chap devor, O'ng devor, Yuqoridan) va **Rasm uchun** (360, 1–4). Alohida kichik **⟲** tugma kamera siljigandagina chiqadi. | 3D pastida doimiy segment qatori: Umumiy · Old · Chap · O'ng · Yuqori. | Burchakda 44 px kub (CAD uslubi): yuzini bossang — o'sha devor, tepasi — yuqoridan, markazi — umumiy. |
| Telefon 375 px | Yangi doimiy tugma faqat ⟲ (44 px, sarlavha ostidagi qatorda). | Bosqich+undo qatori ustida yana 1 qator (~48 px) — 3D kichrayadi. | 1 kichik element, lekin yangi foydalanuvchiga notanish. |
| Desktop | Xuddi shu ro'yxat pastdan yuqoriga ochiladi. | Joy yetarli, yaxshi ko'rinadi. | Yaxshi ishlaydi. |
| Ish hajmi | Kichik: `wallFraming` va `presetVersion` qayta ishlatiladi, yangi «yuqoridan» ramkasi. | O'rta. | Katta (3D gizmo, sinash). |
| Kamchilik | Burchaklar 1 tap chuqurroqda. | «B3» qaroriga zid (ikkinchi qator). | O'rganish kerak; testerning «oson» maqsadiga zid. |

**Tavsiya — A.** Bitta kamera tugmasi «qayerdan qarash»ning yagona joyi bo'ladi, B3 qarori buzilmaydi, mavjud kod qayta ishlatiladi.

### A — telefon eskizi (375 px)

```
┌───────────────────────────────────────┐
│ ‹      [📷] [AI] [🔓] [?] [⋮]          │  ← sarlavha (PhoneTopTools)
│ [⟲]                                    │  ← faqat kamera siljiganda
│   ┌───────────────────────────┐        │
│   │ KO'RINISH                 │        │  ← 📷 bosilganda pastga ochiladi
│   │ (⌂) Umumiy                │        │
│   │ (▣) Old devor             │        │
│   │ (◧) Chap devor            │        │
│   │ (◨) O'ng devor            │        │
│   │ (⊤) Yuqoridan             │        │
│   │ RASM UCHUN                │        │
│   │ (360) Atrofga qarash      │        │
│   │ (1)(2)(3)(4) Burchakdan   │        │  ← 4 ta kichik doira bir qatorda
│   └───────────────────────────┘        │
│              3D xona                   │
│ [Bosqich 4/9 ˄]          [↶] [↷]       │
└───────────────────────────────────────┘
```

- Ro'yxat ochiq paytda qolgan qator `invisible` (hozirgi qoida).
- Ko'rinish tanlanganda ro'yxat yopiladi, kamera ~400 ms da buriladi; tanlangan qator `aria-pressed`.
- Barmoq bilan kamera surilsa tanlov belgisi o'chadi va **⟲** chiqadi; ⟲ = Umumiy (`presetVersion + 1`), keyin yashirinadi.
- 360 yoki 1–4 ichidan «Ko'rinish» bosilsa — avval erkin 3D ga qaytadi, keyin buriladi.
- Ko'chirish rejimi, tur va 2D reja ko'rinishlarida «Ko'rinish» guruhi yashirin.

### 6b. «Xohlagan tarafdan rasmga olish» (testerning qo'shimcha fikri)

Bu alohida qaror. Hozir bepul skrinshotni faqat 1–4 burchak kameradan olish mumkin.

| | 6b-1. Hozircha o'zgarmaydi (**tavsiya**) | 6b-2. «Shu ko'rinishni rasmga olish» |
|---|---|---|
| Nima | 4 burchak kamera qoladi; Ko'rinish burchaklari faqat ko'rish uchun. | Erkin 3D (yoki Ko'rinish burchagi)da 📷 «Rasmga olish» — hozirgi kadrni bepul saqlaydi (`ViewStillSheet` qayta ishlatiladi). |
| Nega | Kichik qamrov, 7-band bilan birga chiqadi. | Tester aynan shuni so'ragan, lekin yana bir tugma va perspektiva/aspekt qoidalari kerak. |

Tavsiya: 6b-1 hozir, 6b-2 ni keyingi testerlar fikridan keyin alohida.

## 7. «Render» tugmasi — variantlar

| | A. Ikkiga ajratilgan nom + kredit belgisi (**tavsiya**) | B. «Render» qoladi + (i) izoh | C. Ikki qatorli tugma |
|---|---|---|---|
| 360 tugmasi | **✨ AI rasm** + kichik «kredit» belgisi | **Render ⓘ**; ⓘ bosilsa qisqa izoh | «Real rasm» / ostida mayda «AI · kredit» |
| 1–4-kamera tugmasi | **📷 Rasmga olish** (bepul, kreditsiz) | Render ⓘ (bepul ekani izohda) | «Rasm» / «bepul» |
| Birinchi bosishda | `RenderSheet` sarlavha + izoh yangilanadi (pastdagi matn); «Render qilish» → «AI rasm yaratish · 1 kredit» | Xuddi shu varaq | Xuddi shu varaq |
| 375 px eni | ~110 px, sig'adi | ~100 px | ~120 px, 2 qator — qator balandligi oshadi |
| Kamchilik | So'z o'zgaradi — eski FAQ/videolar «Render» deydi | Jargon qoladi, izohni ko'pchilik bosmaydi | Mayda matn telefonda o'qilmaydi |

**Tavsiya — A.** Muammo nomda: bir so'z ikki xil narsa (pullik AI va bepul skrinshot). Ajratilgan nom buni tugmaning o'zida
hal qiladi, izohga bog'liq emas. Kredit soni backend bersa belgi «1 kredit» bo'ladi, bermasa faqat «kredit» (builder tekshiradi).

### i18n — taklif (A)

| Kalit (taklif) | uz | ru | en |
|---|---|---|---|
| `render.nomi` (360 tugma) | AI rasm | AI-фото | AI photo |
| `render.kredit_belgi` | kredit | кредит | credit |
| `render.kadr.olish` (1–4 tugma) | Rasmga olish | Снимок | Take picture |
| `render.sarlavha` | Fotorealistik AI rasm | Фотореалистичное AI-фото | Photorealistic AI picture |
| `render.izoh` | 3D xonangizdan AI haqiqiy fotosuratdek rasm chizadi. Har bir rasm kredit sarflaydi; «AI rasm yaratish»ni bosmaguningizcha hech narsa sarflanmaydi. | AI рисует по вашей 3D-комнате изображение, похожее на настоящую фотографию. Каждое фото расходует кредит; пока вы не нажмёте «Создать AI-фото», ничего не списывается. | AI turns your 3D room into a picture that looks like a real photo. Each picture uses a credit; nothing is spent until you tap “Create AI photo”. |
| `render.boshlash` | AI rasm yaratish | Создать AI-фото | Create AI photo |
| `render.qayta` | Yana AI rasm | Ещё AI-фото | Another AI photo |
| `render.renderlarim` | Rasmlarim | Мои фото | My pictures |

`render.nomi` hozir ikkala tugmada ishlatiladi; 1–4 tugma yangi `render.kadr.olish` kalitiga o'tadi.

### i18n — 6A (kamera)

| Kalit (taklif) | uz | ru | en |
|---|---|---|---|
| `studio.lib.camera.guruh_korinish` | Ko'rinish | Вид | View |
| `studio.lib.camera.guruh_rasm` | Rasm uchun | Для снимка | For pictures |
| `studio.lib.camera.umumiy` | Umumiy | Общий | Overview |
| `studio.lib.camera.old` | Old devor | Передняя стена | Front wall |
| `studio.lib.camera.chap` | Chap devor | Левая стена | Left wall |
| `studio.lib.camera.ong` | O'ng devor | Правая стена | Right wall |
| `studio.lib.camera.yuqori` | Yuqoridan | Сверху | From above |
| `studio.lib.camera.c360_title` | Atrofga qarash | Осмотреться | Look around |
| `studio.lib.camera.burchakdan` | Burchakdan | Из угла | From a corner |
| `studio.lib.camera.qaytarish` (⟲ aria-label) | Boshlang'ich ko'rinish | Исходный вид | Reset view |

## Builder uchun qoldiriladi

- «Yuqoridan» ramkasi: masofa va `maxPolarAngle` vaqtincha bo'shatilishi; cutaway/diorama qanday yoqiladi.
- Kamera «siljidi»ni aniqlash chegarasi (⟲ ko'rsatish uchun).
- Kredit sonini backenddan olish mumkinmi (`backend/app/config.py` render narxi).
- Tur matnlari (`camera` qadami) yangi guruhlarga moslashtiriladi.

## Testlar (TDD, tasdiqdan keyin)

- `CameraList`: ikki guruh, tartib, tanlov `aria-pressed`, ko'rinish tanlansa ro'yxat yopiladi.
- Old/chap/o'ng devorni tanlash funksiyasi (toza): to'g'ri burchakli va L xona.
- ⟲: siljishdan keyin chiqadi, bosilsa `presetVersion` oshadi va yashirinadi.
- CameraBar: 360 tugma matni «AI rasm» + kredit belgisi; 1–4 tugma «Rasmga olish»; Render bosilganda hech qanday so'rov ketmaydi (varaq ochiladi xolos).
- uz/ru/en kalitlari mavjud (i18n kalit testi).
- 375×812 va desktop preview skrinshotlari PR ga.
