# AI dizayn: AI o'zi chizgan ilhom va 3 ta variant

Sana: 2026-12-18. Holat: egasi tasdig'ini kutmoqda.

## Maqsad va sabab

Loyiha nomi «Andoza AI», shuning uchun AI dizayn ilovaning boshqa ta'mirlash ilovalaridan ajralib turadigan asosiy xususiyati bo'lishi kerak (egasining so'zi). Hozir u bunday emas:

- 2026-12-18 dagi prod sinovi: 5 so'rov × 3 marta, kreativlik **4/10**.
  - Bir xil so'rovga deyarli bir xil natija keladi (minimalizm va skandinav 3/3 aynan bir xil).
  - Bo'yoq doim «Inoria», oboy deyarli tanlanmaydi, aksent devor doim C devorda.
  - «Jasur» so'rovi faqat «to'q» natija beradi.
- Bu xatolar (shu jumladan «Boshqa variant» bir xil so'rov yuborishi, xulosa matni mos kelmasligi, «P1» yorlig'i ko'rinishi) alohida PR'da tuzatilmoqda (sub-sessiya `ai-design-fixes`). Shu hujjat o'sha tuzatishlardan keyingi qadam.

Egasining g'oyasi: haqiqiy dizayner avval ilhom qidiradi (Pinterest va h.k.), keyin loyiha qiladi. AI ham shunday ishlasin. Ilhomni qayerdan olish muhokama qilindi va **egasi «AI o'zi chizadi» ni tanladi**: g'oya ham AI'dan kelsin, faqat moslashtirish emas.

## Foydalanuvchi nimani ko'radi

1. Studio'da AI dizayn paneli, odatdagidek: «zamonaviy yotoqxona» yozadi (yoki qo'llangan uslub kartasi ostidagi «✨ AI bilan 3 variant» tugmasini bosadi).
2. 3 ta karta paydo bo'ladi va birma-bir to'ladi (kutish 20–40 soniya, har karta o'z holatini ko'rsatadi):
   - **Xavfsiz** — so'rovga eng yaqin, klassik talqin.
   - **Jasur** — kuchli rang yoki naqsh, aksent devor, kontrast.
   - **Kutilmagan** — so'rovdagi ruhni saqlagan holda kutilmagan juftlik yoki material.
3. Har kartada: **AI chizgan ilhom rasmi**, uning ostida variant nomi va 1 jumlalik g'oya, do'kon mahsulotlari bilan taxminiy jami narx.
4. Kartani bosganda variant xonaga qo'llanadi va 3D'da ko'rinadi. Boshqa kartani bosish oldingisini almashtiradi. «Bekor qilish» xonani AI dizayndan oldingi holatiga qaytaradi.
5. Matn xulosasi faqat haqiqatan qo'llangan mahsulotlarni nomlaydi.

Telefon (375×812, halqali Studio) asosiy ko'rinish. Matn eskizi:

```
┌─────────────────────────────┐
│  [ilhom rasmi]  [ilhom]  [..│  ← gorizontal surish
│  Xavfsiz        Jasur        │
│  «Iliq oq, eman pol»         │
│  ~4 850 000 so'm             │
│  [ Qo'llash ]                │
└─────────────────────────────┘
```

## Maqsadlar

- Har so'rovda 3 ta **ko'zga ko'rinarli farqli** variant: 3 tadan kamida 2 tasida devor qoplamasi (bo'yoq rangi/brendi yoki oboy) **va** pol boshqacha.
- G'oyani AI beradi: ilhom rasmi har safar yangidan chiziladi, foydalanuvchiga ko'rsatiladi.
- Hamma qo'llangan narsa do'kondan va sotib olinadigan (hozirgi qoida saqlanadi).
- Sinovni takrorlash (o'sha 5 so'rov × 3) bo'yicha kreativlik **≥ 7/10**, o'sha mezon bilan.

## Maqsad emas (non-goals)

- Ilhom kutubxonasi, Pinterest qidiruvi, Unsplash/Pexels (ko'rib chiqildi va rad etildi, pastda).
- Natijaning fotoreal renderi (MyArchitectAI render alohida funksiya, tegilmaydi).
- Yangi 3D mebel modellari yaratish; mebelni joylash kodi o'zgarmaydi.
- Mavjud «rasmdan dizayn» va «Pinterest pin havolasidan dizayn» yo'llari o'zgarmaydi.

## Bo'lmasligi kerak (anti-goals)

- 3 ta variant bir-biriga o'xshab qolishi — bu funksiyaning butun ma'nosini yo'qotadi.
- Ilhom rasmida ko'rinadigan narsa va 3D natija butunlay boshqa bo'lishi (masalan, rasm yashil, xona oq). Mahsulot aynan bo'lmasa ham, rang va material turi rasmga yaqin bo'lsin.
- Ichki yorliqlar (O1, P1), xom katalog nomlari yoki texnik matn foydalanuvchiga chiqishi.
- Rasmda matn, logotip, odam yuzi yoki nomaqbul kontent.
- Foydalanuvchining xonasi uning roziligisiz o'zgarib qolishi: qo'llash faqat karta bosilganda.

## Cheklovlar

- Backend FastAPI/Celery, frontend React/Three.js Studio; Flutter ilovasi Studio'ni WebView'da ko'rsatadi.
- Mavjud kalitlar: `OPENAI_API_KEY` (matn va vision; prod builder modeli gpt-5.4-mini) va `GEMINI_API_KEY`. Yangi provayder qo'shish egasining roziligi bilan.
- Har bir AI chaqiruvi pullik. Hozirgi limitlar: matnli dizayn kuniga 100 ta, rasmdan dizayn `IMAGE_DESIGN_DAILY_LIMIT` = 10.
- Merge master'ga prod'ni deploy qiladi; migratsiyalar avtomatik.

## Ko'rib chiqilgan yondashuvlar

| Yondashuv | Afzallik | Kamchilik | Qaror |
|---|---|---|---|
| **A. AI ilhom rasmini o'zi chizadi** | G'oya AI'dan; har safar yangi; huquqiy muammo yo'q; admin ishi yo'q | Har dizayn bir necha sent va 20–40 s; rasmdagi narsa do'konda bo'lmasligi mumkin | **Tanlandi** (egasi) |
| B. Admin tanlagan ilhom kutubxonasi (Unsplash/Pexels + belgi) | Tez, arzon | G'oya odamdan keladi, «AI ishlayapti» hissi kuchsiz; Unsplash rasmlarni AI'ga yuborish uchun alohida ruxsat talab qiladi; admin har hafta rasm tekshiradi | Rad etildi |
| C. Pinterest'ni server qidiradi | Ko'p g'oya | Ochiq qidiruv API'si yo'q, sahifani o'qish qoidaga zid va serverni bloklatadi | Rad etildi |
| D. Rasm chizmasdan, faqat 3 ta matnli konsepsiya | Arzon va tez | Foydalanuvchi «AI chizgan» narsani ko'rmaydi; wow-effekt yo'q | Rad etildi |

## Qanday ishlaydi (egasi hal qilgan va mening qarorlarim)

### Oqim

1. **Konsepsiyalar (1 matnli chaqiruv).** So'rov, xona turi, xona o'lchami, eshik/deraza soni va do'konning qisqa xulosasi (qaysi oboy uslublari, pol turlari, bo'yoq ranglari mavjud) asosida AI 3 ta qisqa konsepsiya yozadi: «xavfsiz», «jasur», «kutilmagan». Har biri: nomi, 1 jumla g'oya, palitra, devor va pol materiali, ilhom rasmi uchun inglizcha prompt. Uchtasi bir-biridan farqli bo'lishi talab qilinadi. *(Mening qarorim: do'kon xulosasini berish konsepsiyani amalga oshirib bo'ladigan qiladi.)*
2. **Ilhom rasmlari (3 ta rasm chaqiruvi, parallel).** Har konsepsiyadan bitta interyer rasmi chiziladi. Promptga xona turi, taxminiy proporsiya va «matn, logotip, odam yo'q» qo'shiladi.
3. **Rejalar (3 ta vision chaqiruvi, parallel).** Har rasm mavjud «rasmdan dizayn» quvuridan o'tadi (`backend/app/services/design_image.py` → `_run_design(..., image=...)`), konsepsiya matni prompt sifatida qo'shiladi. Natija — hozirgi format bilan bir xil reja, faqat do'kon mahsulotlari.
4. **Javob.** Har variant: ilhom rasmi URL'i, nomi, g'oyasi, reja, taxminiy narx. Frontend mavjud `applyDesignPlan` bilan qo'llaydi, `snapshotDesign`/`restoreDesign` bilan qaytaradi (`frontend/src/lib/aiDesign.ts`).

### Mening qarorlarim (egasi tekshirsin)

- **Ish fonda:** so'rov Celery vazifasini boshlaydi; frontend holatni so'rab turadi (yoki SSE), har karta tayyor bo'lishi bilan ko'rsatiladi. Sabab: 20–40 s HTTP so'rovi WebView'da uzilishi mumkin.
- **Rasmlar saqlanadi:** mavjud obyekt omborida `ai-inspiration/<room_id>/…` ostida, xonaga bog'langan, **30 kun** turadi, keyin o'chiriladi. Sabab: foydalanuvchi panelni qayta ochganda variantlarini ko'rsin.
- **Limit:** alohida pul `ai_concept`, **kuniga 5 ta** «3 variantli dizayn» bir foydalanuvchiga. Bitta bosish = 1 matn + 3 rasm + 3 vision chaqiruvi. Admin uchun limit yo'q. Sozlamada `AI_CONCEPT_DAILY_LIMIT`, 0 bo'lsa funksiya o'chadi va panel eski bitta dizayn rejimida ishlaydi.
- **Xato bo'lsa:** bitta variant yiqilsa, qolgan ikkitasi ko'rsatiladi, yiqilgan karta «qayta urinish» tugmasi bilan; uchala rasm yiqilsa, eski bitta dizayn qaytariladi va limitdan olinmaydi.
- **Farqlilik rasmga moslikdan ustun:** 3 ta reja tayyor bo'lgach, server tekshiradi: ikki variantda bir xil pol mahsuloti yoki bir xil bo'yoq/oboy bo'lsa, keyingisi uchun rasmga eng yaqin **boshqa** mahsulot olinadi (bir xil material turi ichida, masalan boshqa yog'och laminat). Sabab: egasining asosiy shikoyati — takrorlanish. Konsepsiya bosqichi 9 ta tayyor shablonga qulflanmaydi: uslub so'zi faqat ilhom sifatida beriladi.
- **Limit tugasa:** panel jim holda eski bitta dizaynga o'tadi (matnli 100/kun puli) va «Bugungi 3 variantli dizaynlar tugadi» degan kichik yozuv chiqadi.
- **Uslub kartalari va xona turi tugmalari (egasi 2026-12-19 da C ni tanladi):** avvalgidek bepul va darhol — tayyor uslubni qo'yadi, kunlik limitdan olmaydi, «Bepul, darhol» yozuvi qoladi. Karta qo'llangach, uning ostida «✨ AI bilan 3 variant» tugmasi chiqadi: bosilsa, shu uslub nomi so'rov bo'lib pullik 3 variant boshlanadi (kunlik 5 tadan 1 ta). Mehmonga tugma ko'rinmaydi; limit tugasa tugma o'chiq turadi va «Bugungi 3 variantli dizaynlar tugadi» deb yozadi; server 3 variantni o'chirgan bo'lsa tugma ko'rinmaydi. Xona turi tugmalari faqat xona turini o'zgartiradi, AI so'rovi yubormaydi.
- **Qayta urinish va «Boshqa variant»:** yiqilgan bitta kartani qayta urinish faqat shu kartaning rasmi va rejasini qayta qiladi va limitdan olinmaydi. «Boshqa variant» yangi 3 talik to'plam yaratadi (yangi konsepsiyalar, oldingilaridan farqli) va limitdan 1 ta oladi.
- **Kim ishlata oladi:** faqat ro'yxatdan o'tgan foydalanuvchilar (hozirgi `registered_user("ai_design")` qoidasi). Mehmonlar eski bitta dizaynni ishlatadi.
- **Rasmlarni o'chirish:** 30 kundan keyin, shuningdek xona yoki hisob o'chirilganda (`ai-inspiration/` prefiksi `account_deletion` tozalashiga qo'shiladi).
- **Narx:** taxminiy jami — qo'llangan do'kon mahsulotlarining narxi × maydon, mavjud smeta mantiqidan. Agar bu katta ish bo'lsa, birinchi versiyada narxsiz chiqarish mumkin.

## Quruvchiga qoldirilgan

- **Rasm modeli:** mavjud kalitlar bilan ishlaydiganlaridan (OpenAI rasm modeli yoki Gemini rasm modeli) tanlash. 5 ta sinov so'rovida sifat, narx va tezlikni solishtirib, natijani PR'da jadval bilan ko'rsatish. Sozlamada `AI_IMAGE_MODEL`.
- Rasm o'lchami va sifati (telefon kartasi uchun ~1024 px yetarli).
- Konsepsiya promptining aniq matni; «jasur» va «kutilmagan» ni qanday ta'riflash.
- Holatni so'rash usuli (polling yoki SSE).
- Testlar: backend (konsepsiya farqliligi, limit, qisman xato), frontend (3 karta, qo'llash/qaytarish, 375×812).
## Qabul sinovi

- **Tartib:** bu ish `ai-design-fixes` PR'i master'ga merge bo'lgandan keyin, yangi master'dan boshlanadi (ikkalasi `ai_designer.py` va AI panelga tegadi).
- **So'rovlar** (2026-12-18 sinovidagi bilan bir xil), har biri 3 marta, 4×3 m bo'sh sinov xonasida:
  1. «yorug' va shinam yotoqxona» (uslubsiz)
  2. «zamonaviy minimalizm»
  3. «klassik, hashamatli mehmonxona»
  4. «jasur, kutilmagan ranglar»
  5. «skandinav uslubi, tabiiy yog'och»
- **Baholash** (har so'rov bo'yicha, keyin o'rtacha; baholovchi — alohida sub-sessiya, egasi skrinshotlarni ko'radi):
  - bitta to'plamdagi 3 variant farqi: devor va pol mahsulotlari takrorlanmasligi (0–4 ball);
  - so'rovga moslik va «jasur»/«kutilmagan» haqiqatan shundayligi (0–3 ball);
  - 3D natijaning ilhom rasmiga o'xshashligi (0–2 ball);
  - xulosa matni xatosiz, ichki yorliqsiz (0–1 ball).
  - Maqsad: o'rtacha ≥ 7/10. Eski natija shu mezon bo'yicha ham taxminan 4/10.
- Mahalliy sinovda pullik chaqiruvlar soni PR'da yoziladi; prod sinovi merge va deploydan keyin, egasining Chrome profili orqali.

## Ochiq savollar

Yo'q. Quruvchi tekshiruvining 6 ta savoli yuqorida mening qarorlarim sifatida yopildi.
