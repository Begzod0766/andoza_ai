# Quvur kartasi: telefon tekshiruvi (2026-11-29)

PR 4 (quvur UX MVP). Tekshiruv haqiqiy telefonda, WebView ichida o'tkaziladi.

**Muhit:** qurilma, OS, ilova versiyasi, til va xona nomini natija yozganda to'ldiring.

## 1. Asosiy ro'yxat

| Qadam | Kutilgan | ✓ |
|---|---|---|
| Ingichka quvurga nuqta yaqinida bosing | Quvur tanlanadi, karta ochiladi | |
| Ingichka quvurga devor yaqinida bosing | Quvur tanlanadi, devor tanlanmaydi | |
| Ikki barmoq bilan kattalashtirish quvurdan boshlansin | Kamera kattalashadi. Quvur tanlanmaydi | |
| Bir barmoq bilan aylantirish quvurdan boshlansin | Kamera aylanadi. Quvur tanlanmaydi | |
| Quvurni bosib turing | Tasodifiy tanlash yoki surish bo'lmaydi | |
| Devor menyusi (halqa) ochiq. Quvurni bosing | Avval halqa yopiladi, keyingi bosish kartani ochadi | |
| Quvurni deraza yoki eshik kesishgan joyda bosing | Karta ochiladi. Eshik/deraza tahrirlagichi ochilmaydi | |
| Karta ochiq. Telefon panelini «Jihozlar»da yoping yoki quvur qatlamini o'chiring | Karta yopiladi | |
| Variantni tanlang va darhol «Bekor qilish» | Bir qadam qaytadi, hech narsa o'smaydi | |
| Variantni tanlang va sahifani qayta yuklang | Tanlov saqlanadi | |
| Karta ochiq. Kamerani aylantiring | Karta o'z joyida qoladi. Quvur belgisi quvur bilan birga yuradi | |
| Karta ochiq. Stoyakni suring | Karta yopiladi yoki to'g'ri yangilanadi. Xato yo'q | |
| Har bir variantni tanlang. So'mni «Smeta» yorlig'i bilan solishtiring | Karta farqi va Smeta farqi bir xil | |
| Mehmon xonasi | Karta xatosiz ochiladi | |
| Oflayn (samolyot rejimi) | Faqat metr ko'rinadi | |
| iOS: «Harakatni kamaytirish» yoqilgan | Animatsiya yo'q yoki juda yumshoq. Quvur to'g'ri joyga tushadi | |
| Til: uz | Matnlar o'zbekcha, sig'adi | |
| Til: ru | Matnlar ruscha, sig'adi | |
| Til: en | Matnlar inglizcha, sig'adi | |

## 2. Oldingi ko'riklardan qolgan bandlar

| Qadam | Kutilgan | ✓ |
|---|---|---|
| Tanlangan quvur ostidagi yorug'lik | Yorug'lik quvurning ostida chizilgan, ustida emas | |
| Tor telefon ekranida karta | Karta ekranga sig'adi. Pastga yopishmaydi (jihoz kartasi kabi) | |
| «Boshqa tomondan aylanib o'tsin» ni bosing | Quvur ko'chadi, karta eski joyida qoladi | |
| O'sish animatsiyasi oxiri | Yangi nuqta kesimni yoki Ø110 uzunligini o'zgartirsa, boshqa magistrallar biroz «sakrashi» mumkin. Qanchalik bilinishini yozing | |
| Android WebView: o'sish animatsiyasi | Silliq, qotmaydi | |
| Android WebView: butun sxemani ochish | Silliq, qotmaydi | |
| Kanalizatsiyaning tik tarmog'iga aniq bosing | «Boshqa tomondan aylanib o'tsin» baribir taklif qilinadi | |
| Narxlar yo'q (samolyot rejimi yoki narx yuklanishidan oldin) | Metr ko'rinadi, «Narx yuklanmadi» yoziladi. «0 so'm» hech qachon chiqmaydi | |

## Ochiq savollar (egasi uchun)

1. AI panelidagi «Qaytarish» nuqtalarni qaytarsa, ularning quvurlari o'sadi. Bu bekor qilish hisoblanib, o'smasligi kerakmi?
2. Quvur qatlami o'chiq paytda dizayn qo'llansa, qatlam keyin yoqilganda animatsiya bo'lmaydi. Shunday qoldiramizmi?
