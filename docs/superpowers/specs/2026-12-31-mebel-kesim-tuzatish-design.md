# Mebel: kesim o'lchami, yig'ilish va teshik tuzatishlari

Sana: 2026-12-31. Oldingi speclar: `2026-10-29-mebel-ishlab-chiqarish`, `-fasad`, `-tortma`, `-teshik`, `-raskroy`. Bu hujjat ulardagi quyidagi qoidalarni almashtiradi; qolgani o'z kuchida.

## Material qalinligi
- Kromka: `0, 0.4, 0.8, 1, 2` mm. HDF: `2.5, 3, 4` mm, yangi loyihada 3. Saqlangan loyiha o'z qiymatini saqlaydi; `back.thickness` yozilmagan eski loyiha 4 mm bo'lib qoladi.
- Katalogdan LDSP, fasad, HDF yoki kromka tanlanganda qalinlik nomidan olinadi (`thicknessOfSheet`, `thicknessOfBand`), agar biz kesadigan qalinlik bo'lsa. Keyin qo'lda o'zgartirsa bo'ladi. Ochilgan loyihada hech narsa o'zgarmaydi: farq bo'lsa ogohlantirish chiqadi (`thickness_board/back/facade/edge_visible/edge_hidden`).
- Nom qanday o'qiladi: `16x2070x2800`, `2750мм x 1830мм x 16мм`, `16 мм 2750x1830`; kromkada `0.80x22`, `0.8 мм 22 мм`. Birligi bilan yozilgan qalinlik artikuldagi qiya chiziqdan (`P100/2 0,8 мм`) ustun. Listda 2 mm va undan yupqa son — qoplama yoki sovg'a kromka, qalinlik emas. Ikki xil qalinlik yozilgan bo'lsa (`0,4/2 мм`, `16-18 мм`, `16 и 18 мм`), hech biri olinmaydi. Qalinlikka ulangan son faqat o'zi ham shunday material qalinligi bo'la olsa (list: 2 mm dan qalin, butun, yarim yoki 3,2; kromka: 3 mm gacha) va ortidan boshqa birlik kelmasa ikkinchi qalinlik sanaladi: `16 мм - 5,03 м2`, `16 - 10 шт`, `19х0,4 - 1 м` o'qiladi. Birliksiz `16 - 10` o'qilmaydi: nimaligini bilib bo'lmaydi. Tomonlari metrda yozilgan list (`2,75х1,83х16`) ham o'qiladi: kasrli ikki son tomon, butun son qalinlik; uchalasi kasrli bo'lsa, faqat birligi yozilgani olinadi. Kromkada qiya chiziqli juftlik faqat biri 16–65 mm (en), ikkinchisi 3 mm gacha bo'lsa va oldida harf turmasa o'lcham hisoblanadi (`2/22`); kasr yoki birlik bilan yozilgani 10–100 mm enda ham (`0,4/100 мм`). `15/1`, `P100/2` — artikul. Nomida qalinlik yoki list o'lchami bo'lmasa, sozlamada tanlov ostida shu aytiladi.
- 0,8 mm kromkalash narxi narx daftarida o'z qatorida. Kiritilmagan bo'lsa smetada narxsiz turadi, boshqa kromka narxi qo'yilmaydi. Server narx daftarini qalinligi bo'yicha tekshirmaydi, eski daftarda bu qator bo'sh ochiladi.
- Qoldiqlar ombori: `thickness` 0,1 mm gacha (migratsiya `1786000089`). Qo'lda qo'shishda qalinliklar loyihadagi bilan bir xil ro'yxatdan (HDF 2,5/3/4, boshida 3), material tanlansa nomidan olinadi. Saqlangan qoldiqlarga tegilmaydi.
- Qoldiq faqat o'z qalinligidagi plita o'rniga ketadi. Butun listdan kesilayotgan detal sig'adigan, lekin qalinligi boshqa qoldiq bo'lsa, raskroyda bir qatorda aytiladi (`otherThickness`). Shu qalinlikdagi plita loyihaning o'zida bo'lsa, aytilmaydi.

## Yig'ilish
- Tortma fasadi `(H − n·g)/n` va eni `W − g`: chetda `g/2`, qo'shnilar orasida `g`. Eshik bilan bir chiziqda.
- Eng pastki tortma qutisining HDF tagi `t + 10` dan boshlanadi; quti shuncha past bo'ladi. Boshqa qutilar `fasad − 40`.
- Quti 16 mm LDSP. Tanlangan plita haqiqatan 16 mm bo'lsa (nomidan, nomida bo'lmasa sozlamadan) o'sha material, aks holda alohida materialsiz qator va `drawer_board` ogohlantirishi. Detalda tanlangan plita `chosenMaterialId` bo'lib qoladi: yorliq kodi katalog yuklangan-yuklanmaganiga bog'liq emas.
- Taglik yonlar ostida bo'lsa, undan yuqoriga kirgan konfirmat eng pastki yo'naltiruvchi vintidan kamida 10 mm narida turadi: kerak bo'lsa eng yaqin bo'sh joyga suriladi, taglikdagi teshik bilan birga.
- Qutining old va orqa bo'lagi 70 mm dan qisqa bo'lsa, ikki tomondan kirgan 50 mm konfirmatlar tegadi: `drawer_narrow` (40 mm konfirmat sig'adi).
- Petla plitasi (32 mm oraliqda ikki vint) tokcha cheti va tokcha shtiftiga tushmaydi: petla, chekkadagisi ham, eng yaqin bo'sh joyga suriladi. Joy topilmasa `hinge_shelf`. Eshikdagi kosacha va yondagi plita doim bir balandlikda.
- Konfirmat soni teshiklar xaritasidan sanaladi (qutida 8 ta: har burchakda 2 ta). Mix: orqa HDF va har tortma tagining perimetri / 100 mm.
- Tor detalda qarama-qarshi chetdan kirgan pilot teshiklar uchrashmaydi: chuqurlik `min(60, L/2 − 2)`.

## Paz
`Part.grooves: {face, fromBack, width, depth}[]`. HDF pazda bo'lsa: ikki yon va pastki panelda A yuzada, ustki panelda B (ostki) yuzada; orqa chetdan 16 mm, eni HDF qalinligi, chuqurligi 8 mm, butun uzunlik bo'yicha. Chizmada chiziq bilan (B yuza — uzuq chiziq), teshiklar jadvalida, PDF'da va sex sahifasida. Yorliq kodi pazni faqat u bor detalda hisobga oladi; uchi nomi (W1/W2) o'zgargani kodni o'zgartirmaydi.

## Chetlar nomi
L1/L2/W1/W2 kromka uchun ham, teshik uchun ham bitta chet (`edgeNames(role)`):

| Detal | L1 | L2 | W1 | W2 |
|---|---|---|---|---|
| Yon | old | orqa | tepa | past |
| Pastki, ustki, planka, tokcha | old | orqa | chap | o'ng |
| Eshik | chap | o'ng | tepa | past |
| Tortma fasadi | tepa | past | chap | o'ng |
| Quti yoni | tepa | past | old | orqa |
| Quti oldi/orqasi | tepa | past | chap | o'ng |

Chizmada L1 doim pastda. Yig'ilgan holatda bir-biriga qaraydigan teshiklar shu nom bilan tekshirilgan (`buildable.test.ts`).

## Buyurtma va list
- MDF buyurtmasida har eshik uchun petla soni, balandliklari (eshikning pastki chetidan) va tomoni. CSV'da uchta yangi ustun.
- Har material o'z listida: o'lcham katalog nomidan, bo'lmasa sozlamadagi umumiy list. Tanlangan material katalogda topilmasa (yuklanmagan yoki o'chirilgan), `sheetGuessed` belgisi qo'yiladi (tortma qutisining alohida listiga ham) va raskroyda ham, PDF'da ham shu aytiladi. Butunlay qoldiqdan kesilgan ishga bu tegishli emas: qoldiq o'lchami ma'lum. Ma'lumot hali yuklanayotgan yoki yuklanmagan bo'lsa, «Kesildi» va PDF ishlamaydi, sababi va «Qayta urinish» tepada turadi. Katalog yuklangan, lekin material unda yo'q bo'lsa, faqat xabar: kutadigan narsa yo'q. Katalog sahifama-sahifa (100 tadan) o'qiladi. Navbatdagi sahifa 20 soniyada kelmasa, so'rov yiqilgan hisoblanadi va o'zi yana bir marta so'raydi; unga ham javob kelmasa, «Qayta urinish» chiqadi. Sekin bo'lsa ham kelayotgan ro'yxat kutiladi, vaqtdan keyin kelgani ham olinadi. List tomoni 100–10000 mm butun son — ekranda ham, serverda ham.

## Yangi ogohlantirishlar
`door_wide`, `drawer_wide`, `overlap` (shkaflar bir-biriga kirgan), `hinge_shelf`, `drawer_board`, `drawer_box_low`, `drawer_narrow`. `door_wide` eshikning o'z eniga qaraydi (600 mm dan keng). Hech biri hisobni to'xtatmaydi.

## O'zgartirilmagan (egasidan so'raladi)
Yo'naltiruvchi teshigining balandligi (hozir quti ostidan 8 mm) va bitta eshikning petla tomoni (hozir doim chap).

## Testlar
`rules.test.ts`, `materials.test.ts` — qo'lda hisoblangan misollar; `buildable.test.ts` — keng to'plam: detallar kesishmaydi, teshiklar to'qnashmaydi va juftiga to'g'ri keladi, konfirmat soni teshiklar soniga teng.
