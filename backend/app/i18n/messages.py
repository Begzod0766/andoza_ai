"""Server messages in the caller's language.

Call sites keep raising ``HTTPException(detail="<Uzbek text>")``; the global
exception handler looks the text up in ``MESSAGES`` and answers in the language
of the ``Accept-Language`` header. The key is the source text itself. Messages
that carry a value are built with ``translate_detail("... {name} ...", name=v)``
and the key is that template. A text that is not in ``MESSAGES`` is returned
unchanged. Uzbek is the source language; terminology follows
``docs/i18n-glossary.md``.
"""
from __future__ import annotations

from fastapi import Request

SUPPORTED_LANGUAGES = ("uz", "ru", "en")
DEFAULT_LANGUAGE = "uz"


class TranslatableDetail(str):
    """A message with values. ``str(...)`` is the Uzbek text (so callers that
    never look at the language see exactly what they always saw); the handler
    formats the translated template with the same values."""

    template: str
    values: dict

    def __new__(cls, template: str, **values):
        obj = super().__new__(cls, template.format(**values))
        obj.template = template
        obj.values = values
        return obj


def translate_detail(template: str, **values) -> TranslatableDetail:
    return TranslatableDetail(template, **values)


def request_language(request: Request) -> str:
    """First of uz/ru/en in the Accept-Language header, best q-value first."""
    header = request.headers.get("accept-language", "")
    ranked: list[tuple[float, int, str]] = []
    for index, part in enumerate(header.split(",")):
        tag, *params = (p.strip() for p in part.split(";"))
        if not tag:
            continue
        q = 1.0
        for param in params:
            if param.lower().startswith("q="):
                try:
                    q = float(param[2:])
                except ValueError:
                    q = 0.0
        if q > 0:
            ranked.append((-q, index, tag.lower().split("-")[0]))
    for _, _, lang in sorted(ranked):
        if lang in SUPPORTED_LANGUAGES:
            return lang
    return DEFAULT_LANGUAGE


def translate(text, lang: str):
    """*text* in *lang*; the text itself when there is no translation."""
    if isinstance(text, TranslatableDetail):
        template = MESSAGES.get(text.template, {}).get(lang, text.template)
        return template.format(**text.values)
    if isinstance(text, str):
        return MESSAGES.get(text, {}).get(lang, text)
    return text


def localized(request: Request, text: str) -> str:
    """Translate a message that is returned (not raised) as a response body.
    A request without Accept-Language keeps the source text, like the handler."""
    if not request.headers.get("accept-language"):
        return text
    return translate(text, request_language(request))


def _table(*rows: tuple[str, ...]) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    for row in rows:
        key, ru, en, *uz = row
        out[key] = {"ru": ru, "en": en}
        if uz:
            out[key]["uz"] = uz[0]
    return out


MESSAGES: dict[str, dict[str, str]] = _table(
    # --- auth and access -------------------------------------------------
    ("Not authenticated", "Вы не авторизованы", "Not authenticated", "Kirish talab qilinadi"),
    ("Could not validate credentials", "Не удалось проверить учётные данные", "Could not validate credentials", "Kirish ma'lumotlarini tekshirib bo'lmadi"),
    ("Inactive user account", "Аккаунт отключён", "Inactive user account", "Hisob faol emas"),
    ("Faqat administrator uchun", "Только для администратора", "Administrators only"),
    ("Avtomatik yuklangan hisobotni qo'lda o'zgartirib bo'lmaydi.", "Автоматически загруженный отчёт нельзя изменить вручную.", "Automatically imported reports cannot be edited manually."),
    ("Hisobotlarni hozir yangilab bo'lmaydi.", "Сейчас не удалось обновить отчёты.", "Could not refresh reports right now."),
    ("Biroz kuting.", "Пожалуйста, подождите.", "Please wait a moment."),
    # Admin prices (spec 2026-11-15).
    ("bunday narx yo'q", "такой цены нет", "no such price"),
    ("son bo'lishi kerak", "должно быть числом", "must be a number"),
    ("0 dan katta bo'lishi kerak", "должно быть больше 0", "must be greater than 0"),
    ("juda katta", "слишком большое", "too large"),
    ("butun son bo'lishi kerak", "должно быть целым числом", "must be a whole number"),
    ("OTP service temporarily unavailable. Try again later.", "Сервис кодов подтверждения временно недоступен. Повторите попытку позже.", "OTP service temporarily unavailable. Try again later.", "Tasdiqlash kodi xizmati vaqtincha ishlamayapti. Keyinroq qayta urinib ko'ring."),
    ("Too many OTP requests from this IP. Please wait before trying again.", "Слишком много запросов кода с этого IP-адреса. Подождите перед повторной попыткой.", "Too many OTP requests from this IP. Please wait before trying again.", "Bu IP manzildan tasdiqlash kodi juda ko'p so'raldi. Qayta urinishdan oldin biroz kuting."),
    ("Too many OTP requests. Please wait before trying again.", "Слишком много запросов кода. Подождите перед повторной попыткой.", "Too many OTP requests. Please wait before trying again.", "Tasdiqlash kodi juda ko'p so'raldi. Qayta urinishdan oldin biroz kuting."),
    ("Too many failed attempts. Wait 5 minutes and request a new OTP.", "Слишком много неудачных попыток. Подождите 5 минут и запросите новый код.", "Too many failed attempts. Wait 5 minutes and request a new OTP.", "Juda ko'p muvaffaqiyatsiz urinish. 5 daqiqa kutib, yangi kod so'rang."),
    ("Invalid or expired OTP code.", "Неверный или просроченный код.", "Invalid or expired OTP code.", "Kod noto'g'ri yoki muddati tugagan."),
    ("Refresh token missing.", "Отсутствует токен обновления.", "Refresh token missing.", "Yangilash tokeni yo'q."),
    ("Invalid or expired refresh token.", "Неверный или просроченный токен обновления.", "Invalid or expired refresh token.", "Yangilash tokeni noto'g'ri yoki muddati tugagan."),
    ("User not found.", "Пользователь не найден.", "User not found.", "Foydalanuvchi topilmadi."),
    # Guest mode (spec 2026-11-20).
    ("Bu imkoniyat uchun ro'yxatdan o'ting.", "Для этой функции нужно зарегистрироваться.", "Sign up to use this feature."),
    ("Mehmon rejimi hozircha yoqilmagan.", "Гостевой режим пока не включён.", "Guest mode is not enabled yet."),
    ("Juda ko'p mehmon sessiyasi ochildi. Birozdan keyin qayta urinib ko'ring.", "Открыто слишком много гостевых сессий. Попробуйте позже.", "Too many guest sessions were opened. Please try again later."),
    ("Bu username allaqachon band.", "Это имя пользователя уже занято.", "This username is already taken."),
    ("Username yoki parol noto'g'ri.", "Неверное имя пользователя или пароль.", "Incorrect username or password."),
    ("Bu IP manzildan juda ko'p ro'yxatdan o'tish urinishi bo'ldi. Birozdan keyin qayta urinib ko'ring.", "Слишком много попыток регистрации с этого IP-адреса. Повторите попытку чуть позже.", "Too many sign-up attempts from this IP address. Please try again in a little while."),
    ("Bu IP manzildan juda ko'p kirish urinishi bo'ldi. Birozdan keyin qayta urinib ko'ring.", "Слишком много попыток входа с этого IP-адреса. Повторите попытку чуть позже.", "Too many sign-in attempts from this IP address. Please try again in a little while."),
    ("Bu hisob uchun juda ko'p kirish urinishi bo'ldi. Birozdan keyin qayta urinib ko'ring.", "Слишком много попыток входа в этот аккаунт. Повторите попытку чуть позже.", "Too many sign-in attempts for this account. Please try again in a little while."),
    ("Juda ko'p urinish bo'ldi. Birozdan keyin qayta urinib ko'ring.", "Слишком много попыток. Повторите попытку чуть позже.", "Too many attempts. Please try again in a little while."),
    ("Google orqali kirish hozircha mavjud emas.", "Вход через Google пока недоступен.", "Signing in with Google is not available yet."),
    ("Google orqali kirib bo'lmadi. Qayta urinib ko'ring.", "Не удалось войти через Google. Повторите попытку.", "Could not sign in with Google. Please try again."),
    ("Google bilan bog'lanib bo'lmadi. Birozdan keyin qayta urinib ko'ring.", "Не удалось связаться с Google. Повторите попытку чуть позже.", "Could not reach Google. Please try again in a little while."),
    ("Google hisobingizdagi email tasdiqlanmagan.", "Email в вашем аккаунте Google не подтверждён.", "The email on your Google account is not verified."),
    ("Apple orqali kirish hozircha mavjud emas.", "Вход через Apple пока недоступен.", "Signing in with Apple is not available yet."),
    ("Apple orqali kirib bo'lmadi. Qayta urinib ko'ring.", "Не удалось войти через Apple. Повторите попытку.", "Could not sign in with Apple. Please try again."),
    ("Apple bilan bog'lanib bo'lmadi. Birozdan keyin qayta urinib ko'ring.", "Не удалось связаться с Apple. Повторите попытку чуть позже.", "Could not reach Apple. Please try again in a little while."),
    ("Juda ko'p shikoyat yuborildi. Birozdan keyin qayta urinib ko'ring.", "Отправлено слишком много жалоб. Повторите попытку чуть позже.", "Too many reports sent. Please try again in a little while."),
    ("Shikoyat topilmadi", "Жалоба не найдена", "Report not found"),
    ("Administrator hisobini bu yerdan o'chirib bo'lmaydi", "Аккаунт администратора нельзя удалить здесь", "An administrator account cannot be deleted here"),
    ("Parol noto'g'ri", "Неверный пароль", "Incorrect password"),
    # Phone link and SMS password reset (design 2026-12-03).
    ("Bu telefon raqami boshqa hisobga bog'langan.", "Этот номер телефона привязан к другому аккаунту.", "This phone number is linked to another account."),
    ("Bu raqam allaqachon hisobingizga bog'langan.", "Этот номер уже привязан к вашему аккаунту.", "This number is already linked to your account."),
    ("Agar bu raqam hisobga bog'langan bo'lsa, unga kod yuborildi.", "Если этот номер привязан к аккаунту, на него отправлен код.", "If this number is linked to an account, a code has been sent to it."),
    ("Parolni tiklash kodi bugun juda ko'p so'raldi. Ertaga qayta urinib ko'ring.", "Сегодня код для сброса пароля запрашивали слишком часто. Попробуйте завтра.", "A password reset code was requested too many times today. Please try again tomorrow."),
    ("Noto'g'ri qiymat yuborildi.", "Отправлено недопустимое значение.", "An invalid value was submitted."),
    # --- not found -----------------------------------------------------
    ("Room not found", "Комната не найдена", "Room not found", "Xona topilmadi"),
    ("Apartment not found", "Квартира не найдена", "Apartment not found", "Kvartira topilmadi"),
    ("Xona boshqa joyda o'zgartirilgan. Saqlashdan oldin qayta yuklang.", "Комната была изменена в другом месте. Перезагрузите её перед сохранением.", "The room was changed elsewhere. Reload it before saving."),
    ("Draft not found", "Черновик не найден", "Draft not found", "Qoralama topilmadi"),
    ("Device not found", "Устройство не найдено", "Device not found", "Qurilma topilmadi"),
    ("Estimate not found", "Смета не найдена", "Estimate not found", "Smeta topilmadi"),
    ("Finish not found", "Отделка не найдена", "Finish not found", "Pardoz topilmadi"),
    ("Furniture placement not found", "Расстановка мебели не найдена", "Furniture placement not found", "Mebel joylashuvi topilmadi"),
    ("Usta not found", "Мастер не найден", "Craftsman not found", "Usta topilmadi"),
    ("Job not found", "Задача не найдена", "Job not found", "Vazifa topilmadi"),
    ("Order not found", "Заказ не найден", "Order not found", "Buyurtma topilmadi"),
    ("Render not found", "Рендер не найден", "Render not found", "Render topilmadi"),
    ("Model not found", "Модель не найдена", "Model not found", "Model topilmadi"),
    ("Wall not found", "Стена не найдена", "Wall not found", "Devor topilmadi"),
    ("Opening not found", "Проём не найден", "Opening not found", "Teshik topilmadi"),
    ("Do'kon topilmadi", "Магазин не найден", "Shop not found"),
    ("Model topilmadi", "Модель не найдена", "Model not found"),
    ("Loyiha topilmadi", "Проект не найден", "Project not found"),
    ("Loyiha boshqa joyda o'zgartirilgan. Saqlashdan oldin qayta yuklang.", "Проект был изменён в другом месте. Перезагрузите его перед сохранением.", "The project was changed elsewhere. Reload it before saving."),
    ("Usta topilmadi", "Мастер не найден", "Craftsman not found"),
    ("Material topilmadi", "Материал не найден", "Material not found"),
    ("Buyurtma topilmadi", "Заказ не найден", "Order not found"),
    ("Oboy topilmadi", "Обои не найдены", "Wallpaper not found"),
    ("Bu oboy ro'yxatingizda bor, uni tahrirlang", "Эти обои уже есть в вашем списке, отредактируйте их", "This wallpaper is already in your list, edit it instead"),
    ("Bu rasm kutubxonada allaqachon bor", "Это изображение уже есть в библиотеке", "This image is already in the library"),
    ("Tekshiruvni kutayotgan oboylar juda ko'p (50)", "Слишком много обоев ожидают проверки (50)", "Too many wallpapers are awaiting review (50)"),
    ("Bu sabab matnini ishlatib bo'lmaydi", "Этот текст причины использовать нельзя", "This reason text cannot be used"),
    ("Bu oboy tekshiruvni kutmayapti", "Эти обои не ожидают проверки", "This wallpaper is not awaiting review"),
    # Seller tile and parquet (routers/seller_materials.py, 2026-12-12).
    ("Nomi 1–200 belgi bo'lishi kerak", "Название должно быть от 1 до 200 символов", "The name must be 1–200 characters"),
    ("Narx 1 000 – 20 000 000 so'm/m² oralig'ida bo'lishi kerak", "Цена должна быть от 1 000 до 20 000 000 сум/м²", "The price must be between 1,000 and 20,000,000 so'm/m²"),
    ("category plitka, parket yoki laminat bo'lishi kerak", "category должна быть plitka, parket или laminat", "category must be plitka, parket or laminat"),
    ("finish glossy yoki matte bo'lishi kerak", "finish должен быть glossy или matte", "finish must be glossy or matte"),
    ("surface pol, devor yoki both bo'lishi kerak", "surface должен быть pol, devor или both", "surface must be pol, devor or both"),
    ("tile_w_mm va tile_h_mm kerak", "Нужны tile_w_mm и tile_h_mm", "tile_w_mm and tile_h_mm are required"),
    ("Kafel tomoni 50–2000 mm bo'lishi kerak", "Сторона плитки должна быть 50–2000 мм", "A tile side must be 50–2000 mm"),
    # Seller doors and windows (services/seller_kinds.py, 2026-12-14).
    ("category plitka, parket, laminat, boyoq, eshik yoki deraza bo'lishi kerak", "category должна быть plitka, parket, laminat, boyoq, eshik или deraza", "category must be plitka, parket, laminat, boyoq, eshik or deraza"),
    # Seller ceiling materials (services/seller_kinds.py, 2026-12-14, step 3).
    ("category plitka, parket, laminat, boyoq, eshik, deraza, natyajnoy, gipsokarton, profil, led_lenta, galtel, rozetka, vyklyuchatel, kabel, shchit, chiroq, smesitel, sifon, sochiq_quritgich, boyler, installyatsiya, santex_qism, plintus, radiator, suvoq, shpatlyovka, grunt, plitka_yelimi, zatirka, gidro_mastika, gidro_lenta, skinali, styajka yoki silikon bo'lishi kerak", "category должна быть plitka, parket, laminat, boyoq, eshik, deraza, natyajnoy, gipsokarton, profil, led_lenta, galtel, rozetka, vyklyuchatel, kabel, shchit, chiroq, smesitel, sifon, sochiq_quritgich, boyler, installyatsiya, santex_qism, plintus, radiator, suvoq, shpatlyovka, grunt, plitka_yelimi, zatirka, gidro_mastika, gidro_lenta, skinali, styajka или silikon", "category must be plitka, parket, laminat, boyoq, eshik, deraza, natyajnoy, gipsokarton, profil, led_lenta, galtel, rozetka, vyklyuchatel, kabel, shchit, chiroq, smesitel, sifon, sochiq_quritgich, boyler, installyatsiya, santex_qism, plintus, radiator, suvoq, shpatlyovka, grunt, plitka_yelimi, zatirka, gidro_mastika, gidro_lenta, skinali, styajka or silikon"),
    # Building materials (seller catalogue step 7, 2026-12-14)
    ("Bu materialga bu maydonlar kerak emas", "Для этого материала эти поля не нужны", "This material does not take these fields"),
    ("Qadoq kg bo'lishi kerak", "Упаковка должна быть в кг", "The pack must be in kg"),
    ("Qadoq hajmi chegaradan tashqarida", "Объём упаковки вне допустимого диапазона", "The pack size is out of range"),
    ("1 m² ga sarf chegaradan tashqarida", "Расход на 1 м² вне допустимого диапазона", "The consumption per m² is out of range"),
    ("Litrli gruntga 1 m² ga necha litr ketishi kerak", "Для грунта в литрах укажите расход литров на 1 м²", "A primer in litres needs its litres per m²"),
    ("Lenta uzunligi 1–100 m bo'lishi kerak", "Длина ленты должна быть 1–100 м", "The tape length must be 1–100 m"),
    # Plumbing parts (seller catalogue step 5, 2026-12-14)
    ("Smesitelga bu maydonlar kerak emas", "Для смесителя эти поля не нужны", "A mixer does not take these fields"),
    ("Sifonga bu maydonlar kerak emas", "Для сифона эти поля не нужны", "A trap does not take these fields"),
    ("Sochiq quritgichga bu maydonlar kerak emas", "Для полотенцесушителя эти поля не нужны", "A towel rail does not take these fields"),
    ("Boylerga bu maydonlar kerak emas", "Для бойлера эти поля не нужны", "A water heater does not take these fields"),
    ("Installyatsiyaga bu maydonlar kerak emas", "Для инсталляции эти поля не нужны", "A WC frame does not take these fields"),
    ("Bu qismga bu maydonlar kerak emas", "Для этой детали эти поля не нужны", "This part does not take these fields"),
    ("Sochiq quritgich o'lchami 500×500, 500×600, 500×800, 600×800 yoki 600×1000 mm bo'lishi kerak", "Размер полотенцесушителя должен быть 500×500, 500×600, 500×800, 600×800 или 600×1000 мм", "A towel rail's size must be 500×500, 500×600, 500×800, 600×800 or 600×1000 mm"),
    ("Boyler hajmi 10–300 litr bo'lishi kerak", "Объём бойлера должен быть 10–300 литров", "A water heater must hold 10–300 litres"),
    # Electrical products (seller catalogue step 4, 2026-12-14)
    ("Rozetkaga bu maydonlar kerak emas", "Для розетки эти поля не нужны", "A socket does not take these fields"),
    ("Kalitga bu maydonlar kerak emas", "Для выключателя эти поля не нужны", "A switch does not take these fields"),
    ("Chiroqqa bu maydonlar kerak emas", "Для светильника эти поля не нужны", "A light fixture does not take these fields"),
    ("Kabelga bu maydonlar kerak emas", "Для кабеля эти поля не нужны", "A cable does not take these fields"),
    ("Shchitga bu maydonlar kerak emas", "Для щита эти поля не нужны", "A distribution panel does not take these fields"),
    ("Turini tanlang", "Выберите тип", "Choose the type"),
    ("Kabel kesimi kerak", "Нужно сечение кабеля", "The cable's cross-section is required"),
    ("Kabel kesimi 1.5, 2.5, 4 yoki 6 mm² bo'lishi kerak", "Сечение кабеля должно быть 1.5, 2.5, 4 или 6 мм²", "The cable's cross-section must be 1.5, 2.5, 4 or 6 mm²"),
    ("Shchit modullari 2–72 bo'lishi kerak", "Модулей в щите должно быть 2–72", "A panel must have 2–72 modules"),
    ("Bu mahsulotga smeta kaliti tanlanmaydi", "Для этого товара ключ сметы не выбирается", "This product takes no estimate key"),
    ("Natyajnoy plyonkaga bu maydonlar kerak emas", "Для натяжной плёнки эти поля не нужны", "A stretch film does not take these fields"),
    ("finish matte yoki glossy bo'lishi kerak", "finish должен быть matte или glossy", "finish must be matte or glossy"),
    ("Gipsokarton list bilan sotiladi", "Гипсокартон продаётся листами", "Gypsum board is sold by the sheet"),
    ("Gipsokartonga bu maydonlar kerak emas", "Для гипсокартона эти поля не нужны", "A gypsum board does not take these fields"),
    ("Qalinlik 6–25 mm bo'lishi kerak", "Толщина должна быть 6–25 мм", "The thickness must be 6–25 mm"),
    ("Uzunlik metrda bo'lishi kerak", "Длина должна быть в метрах", "The length must be in metres"),
    ("Uzunlik kerak", "Нужна длина", "The length is required"),
    ("Profilga bu maydonlar kerak emas", "Для профиля эти поля не нужны", "A profile does not take these fields"),
    ("LED lentaga bu maydonlar kerak emas", "Для LED-ленты эти поля не нужны", "An LED strip does not take these fields"),
    ("Galtelga bu maydonlar kerak emas", "Для галтели эти поля не нужны", "A cornice does not take these fields"),
    ("Profil uzunligi 0.5–6 m bo'lishi kerak", "Длина профиля должна быть 0.5–6 м", "A profile must be 0.5–6 m long"),
    ("LED lenta uzunligi 0.5–100 m bo'lishi kerak", "Длина LED-ленты должна быть 0.5–100 м", "An LED strip must be 0.5–100 m long"),
    ("Galtel uzunligi 0.5–4 m bo'lishi kerak", "Длина галтели должна быть 0.5–4 м", "A cornice strip must be 0.5–4 m long"),
    ("width_mm va height_mm kerak", "Нужны width_mm и height_mm", "width_mm and height_mm are required"),
    ("O'lcham chegaradan tashqarida", "Размер вне допустимых пределов", "The size is out of range"),
    ("Eshikka bu maydonlar kerak emas", "Для двери эти поля не нужны", "A door does not take these fields"),
    ("Derazaga bu maydonlar kerak emas", "Для окна эти поля не нужны", "A window does not take these fields"),
    ("door_kind hinged, double_hinged, sliding yoki double_sliding bo'lishi kerak", "door_kind должен быть hinged, double_hinged, sliding или double_sliding", "door_kind must be hinged, double_hinged, sliding or double_sliding"),
    ("door_use ichki yoki kirish bo'lishi kerak", "door_use должен быть ichki или kirish", "door_use must be ichki or kirish"),
    ("window_opening fixed, casement, tilt_turn yoki sliding bo'lishi kerak", "window_opening должен быть fixed, casement, tilt_turn или sliding", "window_opening must be fixed, casement, tilt_turn or sliding"),
    ("frame_material pvc, aluminum yoki wood bo'lishi kerak", "frame_material должен быть pvc, aluminum или wood", "frame_material must be pvc, aluminum or wood"),
    ("glazing 1, 2 yoki 3 bo'lishi kerak", "glazing должен быть 1, 2 или 3", "glazing must be 1, 2 or 3"),
    ("Rang #RRGGBB ko'rinishida bo'lishi kerak", "Цвет должен быть в виде #RRGGBB", "The colour must look like #RRGGBB"),
    ("Brend 80 belgidan oshmasin", "Бренд — не более 80 символов", "The brand must be at most 80 characters"),
    ("Kafelda qalinlik bo'lmaydi", "У плитки не указывается толщина", "A tile has no thickness field"),
    ("Parket va laminatda yuza, o'lcham va joy bo'lmaydi", "У паркета и ламината нет поверхности, размера и места", "Parquet and laminate take no finish, size or surface"),
    ("Qalinlik 2–30 mm bo'lishi kerak", "Толщина должна быть 2–30 мм", "The thickness must be 2–30 mm"),
    ("Tekshiruvni kutayotgan mahsulotlar juda ko'p (50)", "Слишком много товаров ожидают проверки (50)", "Too many products are awaiting review (50)"),
    ("Tasdiqlangan mahsulot rasmini almashtirib bo'lmaydi", "Фото одобренного товара нельзя заменить", "The photo of an approved product cannot be replaced"),
    ("Kafelni parketga aylantirib bo'lmaydi, yangisini qo'shing", "Плитку нельзя превратить в паркет, добавьте новый товар", "A tile cannot become a parquet; add a new product"),
    ("Tasdiqlangan oboyning rasmini almashtirib bo'lmaydi", "Изображение подтверждённых обоев нельзя заменить", "The image of an approved wallpaper cannot be replaced"),
    ("name bo'sh bo'lmasligi kerak", "name не должно быть пустым", "name must not be empty"),
    ("Rasm topilmadi", "Изображение не найдено", "Image not found"),
    ("Havola topilmadi", "Ссылка не найдена", "Link not found"),
    ("Murojaat topilmadi", "Обращение не найдено", "Inquiry not found"),
    ("So'rov topilmadi", "Запрос не найден", "Request not found"),
    ("Mahsulot topilmadi", "Товар не найден", "Product not found"),
    ("Bu mahsulot tekshiruvni kutmayapti", "Этот товар не ожидает проверки", "This product is not awaiting review"),
    ("Xona topilmadi", "Комната не найдена", "Room not found"),
    ("Pin topilmadi yoki u yopiq", "Пин не найден или закрыт", "Pin not found or it is private"),
    # --- AI and Pinterest ----------------------------------------------
    ("AI xususiyatlari hozircha yoqilmagan.", "Функции ИИ пока не включены.", "AI features are not enabled yet."),
    ("Bugungi AI limiti tugadi", "Дневной лимит ИИ исчерпан", "Today's AI limit is used up"),
    ("Loyiha allaqachon kesilgan", "Проект уже раскроен", "The project is already cut"),
    ("Qoldiqlar o'zgargan — raskroyni yangilang", "Остатки изменились — обновите раскрой", "The offcuts have changed — refresh the cutting layout"),
    ("Qoldiq topilmadi", "Остаток не найден", "Offcut not found"),
    ("Studioga qo'yadigan shkaf yo'q", "Нет шкафов, которые можно поставить в студию", "There are no cabinets to put in the Studio"),
    ("Yasalgan mebel faqat mebel sahifasida o'zgaradi", "Мебель, сделанную на странице мебели, можно изменить только там", "Furniture made on the furniture page can only be changed there"),
    ("pieces noto'g'ri", "Неверный pieces", "Invalid pieces"),
    ("{field} fayli yuborilmadi", "Файл {field} не отправлен", "The {field} file was not sent"),
    ("Omborda ko'pi bilan 500 ta qoldiq", "На складе не больше 500 остатков", "At most 500 offcuts in the store"),
    ("AI javob bermadi, qayta urinib ko'ring", "ИИ не ответил, попробуйте ещё раз", "The AI did not answer, try again"),
    ("AI hozir o'chirilgan", "ИИ сейчас отключён", "AI is switched off right now"),
    ("AI hozir javob bermadi. Birozdan keyin qayta urinib ko'ring.", "ИИ сейчас не ответил. Повторите попытку чуть позже.", "The AI did not respond. Please try again in a little while."),
    ("AI uslub qo'yish allaqachon ishlayapti, birozdan keyin qayta urinib ko'ring", "Подбор стилей ИИ уже выполняется, повторите попытку чуть позже", "AI style tagging is already running, please try again in a little while"),
    ("AI javobida reja topilmadi", "В ответе ИИ не найден план", "No plan was found in the AI response"),
    ("AI javobi o'qib bo'lmadi", "Не удалось прочитать ответ ИИ", "The AI response could not be read"),
    ("AI javobi reja emas", "Ответ ИИ не является планом", "The AI response is not a plan"),
    ("AI mos tavsiya topa olmadi. Boshqacha yozib ko'ring.", "ИИ не смог подобрать подходящую рекомендацию. Попробуйте сформулировать иначе.", "The AI could not find a suitable suggestion. Try wording it differently."),
    ("Bugun AI so'rovlar limiti tugadi. Ertaga qayta urinib ko'ring.", "Лимит запросов к ИИ на сегодня исчерпан. Повторите попытку завтра.", "Today's AI request limit has been reached. Please try again tomorrow."),
    ("Bugungi rasmdan dizayn limiti tugadi", "Лимит дизайна по фото на сегодня исчерпан", "Today's limit for designs from a photo has been reached"),
    ("Bugungi 3 variantli dizaynlar tugadi", "Дизайны в 3 вариантах на сегодня закончились", "Today's three-variant designs are used up"),
    ("3 variantli dizayn hozircha yoqilmagan", "Дизайн в 3 вариантах пока не включён", "Three-variant design is not enabled yet"),
    ("Dizayn topilmadi", "Дизайн не найден", "Design not found"),
    ("Bu variant qayta urinishga muhtoj emas", "Этот вариант не нуждается в повторной попытке", "This variant does not need a retry"),
    ("Qayta urinishlar tugadi", "Попытки закончились", "No retries left"),
    ("AI konsepsiyalari o'qib bo'lmadi", "Не удалось прочитать концепции ИИ", "The AI concepts could not be read"),
    ("Bozor narxlarini tekshirish hozircha yoqilmagan", "Проверка рыночных цен пока не включена", "Market price checking is not enabled yet"),
    ("Navbat xizmati ishlamayapti", "Служба очередей не работает", "The queue service is not working"),
    ("Bu Pinterest pin havolasi emas", "Это не ссылка на пин Pinterest", "This is not a Pinterest pin link"),
    ("Pinterest hozir javob bermadi. Birozdan keyin urinib ko'ring", "Pinterest сейчас не отвечает. Повторите попытку чуть позже", "Pinterest did not respond. Please try again in a little while"),
    # --- files and images ----------------------------------------------
    ("Faqat JPEG, PNG yoki WebP rasm yuklang", "Загрузите изображение только в формате JPEG, PNG или WebP", "Upload a JPEG, PNG or WebP image only"),
    ("Rasm hajmi 10 MB dan oshmasligi kerak", "Размер изображения не должен превышать 10 МБ", "The image must not be larger than 10 MB"),
    ("Rasm hajmi {mb} MB dan oshmasligi kerak", "Размер изображения не должен превышать {mb} МБ", "The image must not be larger than {mb} MB"),
    ("Fayl hajmi {mb} MB dan oshmasligi kerak", "Размер файла не должен превышать {mb} МБ", "The file must not be larger than {mb} MB"),
    ("Model hajmi {mb} MB dan oshmasligi kerak", "Размер модели не должен превышать {mb} МБ", "The model must not be larger than {mb} MB"),
    ("Fayl ichidagi model tavsifi (JSON) {mb} MB dan oshmasligi kerak", "Описание модели внутри файла (JSON) не должно превышать {mb} МБ", "The model description inside the file (JSON) must not be larger than {mb} MB"),
    ("Model masshtabi 0 dan katta va {max} dan oshmasligi kerak", "Масштаб модели должен быть больше 0 и не больше {max}", "The model scale must be above 0 and at most {max}"),
    ("Bu masshtabda model {size} m bo'lib chiqadi — {lo}–{hi} m oralig'ida bo'lishi kerak", "При таком масштабе модель выйдет {size} м — она должна быть от {lo} до {hi} м", "At this scale the model comes out {size} m — it must be {lo}–{hi} m"),
    ("Rasm faqat jpeg/png/webp formatida bo'lishi mumkin", "Изображение может быть только в формате jpeg/png/webp", "The image can only be jpeg/png/webp"),
    ("Rasm fayli buzilgan yoki noto'g'ri formatda", "Файл изображения повреждён или имеет неверный формат", "The image file is corrupted or in the wrong format"),
    ("Faqat rasm yuklash mumkin ({formats})", "Можно загружать только изображения ({formats})", "Only images can be uploaded ({formats})"),
    ("Bo'sh fayl yuborildi", "Отправлен пустой файл", "An empty file was sent"),
    ("Empty file received", "Получен пустой файл", "Empty file received", "Bo'sh fayl yuborildi"),
    ("Fayl .glb formatida bo'lishi kerak", "Файл должен быть в формате .glb", "The file must be in .glb format"),
    ("Fayl haqiqiy .glb emas", "Файл не является настоящим .glb", "The file is not a real .glb"),
    ("Faqat GLB model yuklash mumkin", "Можно загружать только модели GLB", "Only GLB models can be uploaded"),
    ("Fayl GLB formatida emas", "Файл не в формате GLB", "The file is not in GLB format"),
    ("Rasmni saqlab bo'lmadi", "Не удалось сохранить изображение", "The image could not be saved"),
    ("Rasmni o'qib bo'lmadi", "Не удалось прочитать изображение", "The image could not be read"),
    ("Bu rasmni tekislab bo'lmadi", "Это фото не удалось выровнять", "This photo could not be evened out"),
    ("Rasm yorqinligini o'zgartirib bo'lmadi", "Не удалось изменить яркость фото", "The photo's brightness could not be changed"),
    ("brightness va auto_brightness birga yuborilmaydi", "brightness и auto_brightness нельзя отправлять вместе", "brightness and auto_brightness cannot be sent together"),
    ("brightness_mode=auto bilan brightness yuborilmaydi", "brightness нельзя отправлять вместе с brightness_mode=auto", "brightness cannot be sent with brightness_mode=auto"),
    ("brightness_mode=manual bilan auto_brightness yuborilmaydi", "auto_brightness нельзя отправлять вместе с brightness_mode=manual", "auto_brightness cannot be sent with brightness_mode=manual"),
    ("brightness_mode=manual uchun brightness kerak", "для brightness_mode=manual нужен brightness", "brightness_mode=manual needs brightness"),
    ("original faqat yangi rasm bilan yuboriladi", "original отправляется только вместе с новым фото", "original is only sent together with a new photo"),
    ("Modelni saqlab bo'lmadi", "Не удалось сохранить модель", "The model could not be saved"),
    ("Ulashish havolasini yaratib bo'lmadi", "Не удалось создать ссылку для обмена", "The share link could not be created"),
    ("Havolani yaratib bo'lmadi", "Не удалось создать ссылку", "The link could not be created"),
    ("Unsupported file type {content_type}. Accepted: {allowed}", "Неподдерживаемый тип файла {content_type}. Допустимые: {allowed}", "Unsupported file type {content_type}. Accepted: {allowed}", "Fayl turi qo'llab-quvvatlanmaydi: {content_type}. Ruxsat etilgan: {allowed}"),
    ("File exceeds maximum allowed size of {mb} MB", "Файл превышает максимально допустимый размер {mb} МБ", "File exceeds maximum allowed size of {mb} MB", "Fayl hajmi ruxsat etilgan {mb} MB dan oshib ketdi"),
    ("Failed to upload photo to storage", "Не удалось загрузить фото в хранилище", "Failed to upload photo to storage", "Rasmni xotiraga yuklab bo'lmadi"),
    ("Failed to store the image", "Не удалось сохранить изображение", "Failed to store the image", "Rasmni saqlab bo'lmadi"),
    ("Render xizmati mavjud emas", "Сервис рендера недоступен", "The render service is not available"),
    ("Render xizmati vaqtincha mavjud emas", "Сервис рендера временно недоступен", "The render service is temporarily unavailable"),
    ("Render navbatga qo‘shilmadi", "Не удалось поставить рендер в очередь", "The render could not be queued"),
    ("Avvalgi render tugashini kuting.", "Дождитесь завершения предыдущего рендера.", "Wait for the previous render to finish."),
    ("3D model xizmati mavjud emas", "Сервис 3D-моделей недоступен", "The 3D model service is not available"),
    ("Render source not found", "Исходное изображение не найдено", "Original image not found", "Asl tasvir topilmadi"),
    ("Render snapshot not found", "Сохранённое состояние комнаты не найдено", "Saved room state not found", "Xonaning saqlangan holati topilmadi"),
    ("Room snapshot too large", "Слишком большой объём данных комнаты", "Room data is too large", "Xona ma’lumotlari hajmi juda katta"),
    ("Invalid room snapshot", "Некорректные данные комнаты", "Invalid room data", "Xona ma’lumotlari noto‘g‘ri"),
    ("Unknown lighting mood", "Неизвестное освещение", "Unknown lighting mood", "Noma'lum yoritish kayfiyati"),
    ("Faqat sotuvchi va administrator uchun", "Только для продавца и администратора", "Sellers and administrators only"),
    # --- shop and seller -----------------------------------------------
    ("Avval do'kon arizasini tasdiqlang", "Сначала подтвердите заявку магазина", "Approve the shop application first"),
    ("Sizda do'kon yo'q", "У вас нет магазина", "You do not have a shop"),
    ("Sizda allaqachon do'kon bor", "У вас уже есть магазин", "You already have a shop"),
    ("Faqat rad etilgan ariza qayta yuboriladi", "Повторно можно отправить только отклонённую заявку", "Only a rejected application can be resubmitted"),
    ("Do'koningiz hali tasdiqlanmagan", "Ваш магазин ещё не подтверждён", "Your shop has not been approved yet"),
    ("Do'koningiz rad etilgan", "Ваш магазин отклонён", "Your shop has been rejected"),
    ("Tasdiqlanmagan modellar ko'p. Avval ular ko'rib chiqilishini kuting", "Слишком много неподтверждённых моделей. Дождитесь, пока их проверят", "Too many models are awaiting approval. Wait for them to be reviewed first"),
    ("Model hali tasdiqlanmagan", "Модель ещё не подтверждена", "The model has not been approved yet"),
    ("category noto'g'ri", "Неверная category", "Invalid category"),
    ("room_type noto'g'ri", "Неверный room_type", "Invalid room_type"),
    ("placement noto'g'ri", "Неверный placement", "Invalid placement"),
    ("Bugun bu do'konga juda ko'p murojaat yubordingiz, ertaga urinib ko'ring", "Сегодня вы отправили слишком много обращений в этот магазин, повторите попытку завтра", "You have sent too many inquiries to this shop today, please try again tomorrow"),
    ("price_uzs manfiy bo'lishi mumkin emas", "price_uzs не может быть отрицательным", "price_uzs cannot be negative"),
    ("price_min price_max dan katta bo'lishi mumkin emas", "price_min не может быть больше price_max", "price_min cannot be greater than price_max"),
    ("partner_tier {allowed} dan biri bo'lishi kerak", "partner_tier должен быть одним из: {allowed}", "partner_tier must be one of: {allowed}"),
    ("category {allowed} dan biri bo'lishi kerak", "category должна быть одной из: {allowed}", "category must be one of: {allowed}"),
    ("room_type {allowed} dan biri bo'lishi kerak", "room_type должен быть одним из: {allowed}", "room_type must be one of: {allowed}"),
    ("room_type {allowed} dan biri (yoki bo'sh) bo'lishi kerak", "room_type должен быть одним из: {allowed} (или пустым)", "room_type must be one of: {allowed} (or empty)"),
    ("placement {allowed} dan biri bo'lishi kerak", "placement должен быть одним из: {allowed}", "placement must be one of: {allowed}"),
    ("model_yaw {allowed} dan biri bo'lishi kerak", "model_yaw должен быть одним из: {allowed}", "model_yaw must be one of: {allowed}"),
    ("sort {allowed} dan biri (yoki bo'sh) bo'lishi kerak", "sort должен быть одним из: {allowed} (или пустым)", "sort must be one of: {allowed} (or empty)"),
    ("styles {allowed} dan bo'lishi kerak", "styles должны быть из списка: {allowed}", "styles must be from: {allowed}"),
    ("Noto'g'ri kind — ruxsat etilgan: {allowed}", "Неверный kind — допустимые значения: {allowed}", "Invalid kind — allowed: {allowed}"),
    ("{field_name} musbat son bo'lishi kerak", "{field_name} должно быть положительным числом", "{field_name} must be a positive number"),
    ("Faqat administrator oboy nomi/narxi/do'konini belgilashi mumkin", "Только администратор может задавать название, цену и магазин обоев", "Only an administrator can set a wallpaper's name, price and shop"),
    ("Faqat administrator o'chira oladi", "Удалять может только администратор", "Only an administrator can delete"),
    ("Holat noto'g'ri", "Неверный статус", "Invalid status"),
    # --- orders ---------------------------------------------------------
    ("Har bir qator katalogdagi material yoki mebelga bog'langan bo'lishi kerak.", "Каждая строка должна быть связана с материалом или мебелью из каталога.", "Every line must be linked to a catalog material or furniture item."),
    ("Bitta buyurtmada faqat bitta do'kon mahsulotlari bo'lishi mumkin.", "В одном заказе могут быть товары только одного магазина.", "One order can only contain products from a single shop."),
    ("Noto'g'ri material ID.", "Неверный ID материала.", "Invalid material ID."),
    ("Noto'g'ri mebel ID.", "Неверный ID мебели.", "Invalid furniture ID."),
    ("Narxi belgilanmagan, buyurtma berib bo'lmaydi: {items}.", "Цена не указана, заказ оформить нельзя: {items}.", "No price is set, so this cannot be ordered: {items}."),
    ("Buyurtma holatini faqat keyingi bosqichga o'tkazish mumkin.", "Статус заказа можно перевести только на следующий этап.", "An order can only be moved to the next stage."),
    ("Bu bosqichda buyurtmani bekor qilib bo'lmaydi.", "На этом этапе заказ отменить нельзя.", "The order cannot be cancelled at this stage."),
    ("Bekor qilish sababini yozing.", "Укажите причину отмены.", "Write the reason for cancelling."),
    ("Bu mahsulotlar hozir do'konda yo'q: {items}. Ularni savatdan olib tashlang.", "Этих товаров сейчас нет в магазине: {items}. Уберите их из корзины.", "These items are out of stock at the shop: {items}. Remove them from the cart."),
    ("Ba'zi mahsulotlar narxi o'zgardi. Yangi narxlarni ko'rib, buyurtmani qayta tasdiqlang.", "Цены на некоторые товары изменились. Проверьте новые цены и подтвердите заказ ещё раз.", "Some prices have changed. Check the new prices and confirm the order again."),
    ("Bu buyurtma kaliti boshqa tarkibdagi buyurtma uchun ishlatilgan. Sahifani yangilab, qayta urinib ko'ring.", "Этот ключ заказа уже использован для заказа с другим составом. Обновите страницу и попробуйте снова.", "This order key was already used for an order with different contents. Reload the page and try again."),
    ("To'lovni buyurtma yo'lga chiqqanidan keyin belgilash mumkin.", "Оплату можно отметить только после отправки заказа.", "Payment can be recorded only once the order has left."),
    # --- usta -----------------------------------------------------------
    ("Sizda usta profili yo'q", "У вас нет профиля мастера", "You do not have a craftsman profile"),
    ("Sizda allaqachon usta profili bor", "У вас уже есть профиль мастера", "You already have a craftsman profile"),
    ("Maksimal narx minimaldan kam bo'lmasligi kerak", "Максимальная цена не должна быть меньше минимальной", "The maximum price must not be lower than the minimum"),
    ("Portfoliyoda {max_items} tadan ortiq rasm bo'lishi mumkin emas", "В портфолио не может быть более {max_items} изображений", "A portfolio cannot have more than {max_items} images"),
    # --- materials ------------------------------------------------------
    ("Nomi 1 dan 200 belgigacha bo'lishi kerak", "Название должно содержать от 1 до 200 символов", "The name must be 1 to 200 characters long"),
    ("Narx musbat bo'lishi kerak", "Цена должна быть положительной", "The price must be positive"),
    ("Qadoq hajmi musbat bo'lishi kerak", "Объём упаковки должен быть положительным", "The pack size must be positive"),
    ("Rulon o'lchami musbat bo'lishi kerak", "Размер рулона должен быть положительным", "The roll size must be positive"),
    ("Kategoriya noto'g'ri", "Неверная категория", "Invalid category"),
    ("Birlik noto'g'ri", "Неверная единица измерения", "Invalid unit"),
    ("Qadoq birligi noto'g'ri", "Неверная единица упаковки", "Invalid pack unit"),
    ("Qadoq hajmi va birligi birga kiritiladi", "Объём и единица упаковки указываются вместе", "Pack size and pack unit must be given together"),
    ("Rulon o'lchami faqat oboy uchun", "Размер рулона указывается только для обоев", "Roll size is only for wallpaper"),
    ("Bunday smeta kaliti yo'q", "Такого ключа сметы нет", "There is no such estimate key"),
    ("chiroq dona bilan sotilishi kerak", "светильник должен продаваться поштучно", "a light fixture must be sold by the piece"),
    ("kabel metrlab (m) sotilishi kerak", "кабель должен продаваться метрами (м)", "cable must be sold by the metre (m)"),
    ("bu mahsulot donalab sotilishi kerak", "этот товар должен продаваться поштучно", "this product must be sold by the piece"),
    ("{key} uchun qadoq birligi {need} bo'lishi kerak", "Для {key} единицей упаковки должна быть {need}", "The pack unit for {key} must be {need}"),
    # --- room scans (iOS) and public room links --------------------------
    ("Juda ko'p so'rov yuborildi. Birozdan so'ng qayta urinib ko'ring.", "Отправлено слишком много запросов. Повторите попытку чуть позже.", "Too many requests were sent. Please try again in a little while."),
    ("Faqat .usdz fayl qabul qilinadi", "Принимаются только файлы .usdz", "Only .usdz files are accepted"),
    ("Bo'sh fayl", "Пустой файл", "Empty file"),
    ("Skan topilmadi", "Скан не найден", "Scan not found"),
    ("Javob noto'g'ri", "Неверный ответ", "Invalid answer"),
    ("Tekshiruv topilmadi", "Проверка не найдена", "Check not found"),
    ("Oddiy skan: rang tahlili yo'q", "Простой скан: без анализа цветов", "Simple scan: no colour analysis"),
    ("USDZ fayl 50 MB dan katta", "Файл USDZ больше 50 МБ", "The USDZ file is larger than 50 MB"),
    ("room_json obyekt bo'lishi kerak", "room_json должен быть объектом", "room_json must be an object"),
    ("room_json noto'g'ri JSON", "room_json — некорректный JSON", "room_json is not valid JSON"),
    ("Xona aniqlanmadi — kamida 3 ta burchak kerak", "Комната не распознана — нужно минимум 3 угла", "The room was not detected — at least 3 corners are needed"),
    ("Rasm turi qo'llab-quvvatlanmaydi", "Этот тип изображения не поддерживается", "This image type is not supported"),
    ("Rasm juda katta (3 MB gacha)", "Изображение слишком большое (до 3 МБ)", "The image is too large (up to 3 MB)"),
    ("Tahlil qilib bo'lmadi, keyinroq urinib ko'ring", "Не удалось выполнить анализ, попробуйте позже", "The analysis failed, please try again later"),
    ("Skanda devor ma'lumotlari yo'q", "В скане нет данных о стенах", "The scan has no wall data"),
    ("wall_indexes noto'g'ri", "wall_indexes некорректен", "wall_indexes is invalid"),
    ("wall_indexes kadrlarga mos emas", "wall_indexes не соответствует кадрам", "wall_indexes does not match the frames"),
    ("surfaces kadrlarga mos emas", "surfaces не соответствует кадрам", "surfaces does not match the frames"),
    ("surfaces noto'g'ri", "surfaces некорректен", "surfaces is invalid"),
    ("Kadrlar soni noto'g'ri", "Неверное количество кадров", "Wrong number of frames"),
    ("3 dan 6 gacha rasm kerak", "Нужно от 3 до 6 фото", "3 to 6 photos are needed"),
    ("GLB hali tayyor emas", "GLB ещё не готов", "The GLB is not ready yet"),
    ("GLB topilmadi", "GLB не найден", "GLB not found"),
    ("Bunday skanerlangan buyum yo'q", "Такого отсканированного предмета нет", "There is no such scanned item"),
    # --- rooms, walls, finishes -----------------------------------------
    ("Opening height exceeds ceiling height", "Высота проёма превышает высоту потолка", "Opening height exceeds ceiling height", "Teshik balandligi shift balandligidan oshib ketdi"),
    ("Ko'pburchak xonalar uchun vertices maydoni talab qilinadi", "Для многоугольных комнат требуется поле vertices", "The vertices field is required for polygon rooms"),
    ("Devor elementlari devor maydonidan oshib ketmoqda", "Элементы стены выходят за её площадь", "The wall's openings exceed the wall's area"),
    ("surface bo'sh bo'lmasligi va {max_len} belgidan oshmasligi kerak", "surface не должна быть пустой и не должна превышать {max_len} символов", "surface must not be empty or longer than {max_len} characters"),
    ("Xonada geometriya yo'q — surface faqat 'wall_a', 'wall_b', 'wall_c', 'wall_d', 'floor' yoki 'ceiling' bo'lishi mumkin", "В комнате нет геометрии — surface может быть только 'wall_a', 'wall_b', 'wall_c', 'wall_d', 'floor' или 'ceiling'", "The room has no geometry — surface can only be 'wall_a', 'wall_b', 'wall_c', 'wall_d', 'floor' or 'ceiling'"),
    ("Xonada '{surface}' nomli yuza yo'q. Mavjud devorlar: {walls} (yoki 'floor' / 'ceiling')", "В комнате нет поверхности '{surface}'. Доступные стены: {walls} (или 'floor' / 'ceiling')", "The room has no surface named '{surface}'. Available walls: {walls} (or 'floor' / 'ceiling')"),
    ("wall_index manfiy bo'lishi mumkin emas", "wall_index не может быть отрицательным", "wall_index cannot be negative"),
    ("wall_index {max_index} dan oshmasligi kerak (xonada {count} ta devor bor)", "wall_index не должен превышать {max_index} (в комнате стен: {count})", "wall_index must not exceed {max_index} (the room has {count} walls)"),
    # --- /smeta waitlist ----------------------------------------------------
    ("Telefon raqami noto'g'ri: +998 90 123 45 67 ko'rinishida yozing", "Неверный номер телефона: введите в виде +998 90 123 45 67", "Invalid phone number: write it as +998 90 123 45 67"),
    ("Telegram username noto'g'ri: 5–32 belgi, lotin harflari, raqam va _", "Неверное имя пользователя Telegram: 5–32 символа, латиница, цифры и _", "Invalid Telegram username: 5–32 characters, Latin letters, digits and _"),
)
