<p align="center"><a href="README.md">English</a> · <b>العربية</b> · <a href="README.fr.md">Français</a></p>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="96" height="96" alt="To_olT">
</picture>

# To_olT for Chrome

<p><b>انقر بالزر الأيمن على صورة أو PDF وعدّله دون رفعه إلى أي مكان.</b></p>

<p><a href="https://toolt.sdxrnx.xyz/extension"><b>تحميل الإضافة</b></a> &nbsp;|&nbsp; <a href="https://toolt.sdxrnx.xyz">فتح موقع To_olT</a> &nbsp;|&nbsp; <a href="https://github.com/SaddexRnx/toolt">كود الموقع</a></p>

</div>

<p align="center"><img src="docs/background.webp" width="100%" alt="To_olT for Chrome"></p>

<div dir="rtl">

هذه إضافة Chrome الخاصة بموقع **[To_olT](https://toolt.sdxrnx.xyz)**، موقعي المجاني الذي يضم 175 أداة للملفات. الموقع يجمع كل شيء في صفحة واحدة، والإضافة تضع أهم المهام في قائمة الزر الأيمن دون الحاجة إلى حفظ الملف أولًا.

## ماذا تفعل

- **الصور:** الحفظ بصيغة JPG أو PNG أو WebP أو PDF، والتصغير إلى حجم محدد (100 أو 200 كيلوبايت أو ما تختاره)، وإزالة الخلفية، وتغيير الأبعاد.
- **ملفات PDF:** تصغير الحجم، وتحويل الصفحات إلى صور، والاحتفاظ ببعض الصفحات، واستخراج النص.
- **اللغات:** العربية والإنجليزية والفرنسية، وتتبع لغة Chrome والوضع الداكن.

<p align="center"><img src="docs/menu.webp" width="49%" alt=""> <img src="docs/pdf.webp" width="49%" alt=""></p>

## الجديد في 1.0.1

الملفات المحفوظة تحافظ على جودتها: الحفظ بالصيغة نفسها يعطيك الملف الأصلي كما هو، وWebP وPDF بلا أي فقدان، وJPG يبقى واضحًا، وحواف إزالة الخلفية أنظف. [كل التغييرات](CHANGELOG.md).

## التثبيت

1. حمّل الملف المضغوط من **[toolt.sdxrnx.xyz/extension](https://toolt.sdxrnx.xyz/extension)** ثم فك ضغطه.
2. افتح `chrome://extensions` وفعّل **وضع مطوّري البرامج** (Developer mode).
3. اضغط **Load unpacked** واختر المجلد `Toolt-extension`. لا تحذف المجلد لأن Chrome يقرأ الإضافة منه.
4. انقر بالزر الأيمن على أي صورة واختر **To_olT**.

تحتاج إلى Chrome 118 أو أحدث على الحاسوب. الإضافة غير متوفرة بعد في متجر Chrome. وإن كان ملف PDF مفتوحًا في التبويب، فانقر زر To_olT في شريط الأدوات، لأن عارض PDF في Chrome لا يعرض قوائم الإضافات.

## الخصوصية

تُقرأ الملفات من الموقع الموجودة فيه وتُعالَج على جهازك. لا يُرسل أي شيء ولا يوجد أي تتبّع. نموذج إزالة الخلفية موجود داخل الإضافة. وإن كان الملف على موقع آخر، يطلب Chrome إذنك قبل أن تقرأه To_olT.

## بناء الإضافة بنفسك

```
npm install
npm run build
```

ثم حمّل المجلد `dist` في Chrome.

## الموقع

تحتاج إلى المزيد؟ يضم **[toolt.sdxrnx.xyz](https://toolt.sdxrnx.xyz)** 175 أداة لملفات PDF والصور والفيديو والصوت والمستندات والبيانات. الكود على [SaddexRnx/toolt](https://github.com/SaddexRnx/toolt).

## الرخصة

[MIT](LICENSE) © 2026 Saddek Renane. المكتبات المستخدمة مذكورة في [THIRD_PARTY.txt](THIRD_PARTY.txt).

وجدت خطأ؟ راسلني على [تيليجرام: @Saddex_x](https://t.me/Saddex_x).

</div>
