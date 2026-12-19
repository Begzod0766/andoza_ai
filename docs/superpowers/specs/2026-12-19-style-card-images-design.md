# AI dizayn: tayyor uslub kartalariga haqiqiy rasm (qisqa dizayn)

Sana: 2026-12-19. Egasi tanladi: «Har uslubga chiroyli rasm» (A varianti).

## Nima uchun
AI dizayn panelidagi 9 ta «Tayyor uslub» kartasi (`frontend/src/components/studio/PresetCards.tsx`,
`frontend/src/lib/presetSwatch.ts`) hozir uslub ranglaridan chizilgan tekis to'rtburchaklar: devor, pol va
kulrang «divan». Egasi: foydalanuvchi bundan xonasi qanday chiqishini tasavvur qila olmaydi.

## Maqsad
- Har uslub kartasida shu uslubdagi haqiqiy interyer rasmi bo'lsin, foydalanuvchi bir qarashda farqni ko'rsin.
- Karta bosilganda hozirgidek bepul va darhol qo'llansin; qo'llangandan keyin «✨ AI bilan 3 variant» tugmasi
  (PR #596, C varianti) o'zgarmaydi.

## Maqsad emas / anti-maqsad
- Foydalanuvchining o'z xonasini kartada ko'rsatish (B varianti) — yo'q.
- Har ochilishda AI chaqirish — yo'q: rasm bir marta yaratiladi, hamma uchun bir xil, foydalanuvchiga pul yo'q.
- Rasm uslub preseti va'da qilmagan narsani ko'rsatmasin (masalan preset'da yo'q kamin yoki rangdagi farq):
  rasm `design_presets.json` dagi devor/aksent/pol/shift/chiroq/mebel ro'yxatiga mos bo'lishi shart.

## Yondashuvlar
- **A. Har uslubga bir martalik AI rasm (tanlandi).** 9 rasm, ~$0.10 bir marta, karta darhol ochiladi.
- B. Studio foydalanuvchi xonasini shu uslubda kichik rasmga oladi: bepul, lekin telefonda 9 ta render sekin,
  bo'sh xonada chiroyli chiqmaydi. Rad etildi.
- C. Stok fotolar (Unsplash/Pexels): presetga aniq mos kelmaydi, litsenziya cheklovlari. Rad etildi.

## Dizayn
Telefon (375 px) ko'rinishi:
```
Tayyor uslublar (bepul, darhol)
┌───────────────┐ ┌───────────────┐
│  [ rasm 4:3 ] │ │  [ rasm 4:3 ] │
│ Neoklassika   │ │ Zamonaviy     │
│ Iliq oq devor,│ │ Kulrang, yog'-│
│ archa parket  │ │ och pol       │
│ ● ● ● ●       │ │ ● ● ● ●       │
└───────────────┘ └───────────────┘
```
- 2 ustun (hozir 3), rasm 4:3, ostida nom, 1 qator qisqa tavsif (uz/ru/en, mavjud `summaryKey` yoki yangi
  qisqa kalit), rang nuqtalari qoladi.
- Rasm yuklanguncha hozirgi rangli swatch ko'rinadi (fallback ham shu) — rasm buzilsa ham karta ishlaydi.
- Tanlangan karta hozirgidek belgilanadi.

## Rasm yaratish (qaror)
- Model: prod'dagi `image_gen.py` yo'li (gpt-image-2), sifat **medium** yoki **high** — 9 ta rasm bir martalik,
  sifat muhimroq. Prompt har preset JSON'idan quriladi (devor rangi, aksent devor, pol turi/naqshi/rangi,
  shift dizayni, chiroqlar, mebel turlari, uslub nomi), «fotorealistik yashash xonasi, ko'z darajasida,
  tabiiy yorug'lik, matn/logotip yo'q».
- Rasmlar repo'ga statik fayl sifatida qo'shiladi (`frontend/public/...`, webp, ~800×600, har biri ≲80 KB),
  versiyalanadi, CDN/xotira kerak emas.
- Yaratish skripti repo'da qoladi (keyin uslub qo'shilsa qayta ishlatish uchun). Kalit kiritilmaydi: skript prod
  api konteynerida (`docker-compose.images.yml` + `IMAGE_TAG`, alohida `run --rm`) ishga tushiriladi va natija
  ko'chirib olinadi, yoki builder boshqa xavfsiz yo'l topadi. Prod ma'lumotlariga yozilmaydi.
- Pullik chaqiruv: 9 ta + qayta urinishlar, jami ≤ 20 ta.

## Builderga qoldirilgan
- Rasm fayl yo'li va nomlash, lazy loading, skript tafsilotlari.
- Rasm presetga mos emas bo'lsa — promptni tuzatib qayta yaratish (≤ 20 chaqiruv ichida).

## Qabul
- 375×812 da skrinshot: 9 karta rasm bilan, fallback ishlaydi (rasm yo'li buzilganda).
- Har rasm o'z presetiga mos (devor/pol rangi, aksent, chiroq) — orkestrator ko'rib chiqadi, egasiga 9 rasm ko'rsatiladi.
- Testlar va CI yashil; merge faqat egasining so'zi bilan.
