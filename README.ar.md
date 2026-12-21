**العربية** | [English](README.md)

<div dir="rtl" align="right">

# Bidi Lens

<p align="center">
  <img src="https://ha-ni12.github.io/bidi-lens/assets/icon128.png" width="96" height="96" alt="شعار Bidi Lens">
</p>

أداة فحص لمحتوى النصوص ثنائية الاتجاه في العربية والفارسية والأردية وغيرها من الكتابات التي تُكتب من اليمين إلى اليسار.

[![CI](https://github.com/Ha-ni12/bidi-lens/actions/workflows/ci.yml/badge.svg)](https://github.com/Ha-ni12/bidi-lens/actions/workflows/ci.yml) [![الإصدار](https://img.shields.io/github/v/release/Ha-ni12/bidi-lens)](https://github.com/Ha-ni12/bidi-lens/releases) [![npm](https://img.shields.io/npm/v/bidi-lens)](https://www.npmjs.com/package/bidi-lens) [![الترخيص: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**الموقع:** [ha-ni12.github.io/bidi-lens](https://ha-ni12.github.io/bidi-lens/) و [العربية](https://ha-ni12.github.io/bidi-lens/ar/): المشكلة، وكيف يعمل، والقواعد، وكيف يقارن بغيره، وخطوات التثبيت.

تتحقق معظم أدوات RTL من انعكاس **التخطيط** عندك. أما Bidi Lens فيتحقق من أن **النص ما زال يُقرأ بشكل صحيح** بعد الانعكاس: رسائل البريد الإلكتروني والروابط التي تسرق الفقرة علامات ترقيمها، وأرقام الهواتف التي تفقد `+` البادئة أو ترتيب مجموعات أرقامها، وأدوات التحكم ثنائية الاتجاه غير المتوازنة، وكتل RTL التي تبقى مورِّثة لاتجاه LTR، ونطاقات الأرقام التي يعتمد اتجاهها على الشرطة (انظر الملاحظة أسفل جدول القواعد).

يأتي بأربع واجهات مبنية على محرك قواعد واحد مشترك:

- **CLI**: يفحص ملفات HTML وCSS، و**يصلح ما يجده** باستخدام `--fix` (أو يعاين النتائج باستخدام `--fix-dry-run`)، ويطبع إطارات الشيفرة، ويُخرج JSON، ويضبط رموز خروج CI.
- **إضافة المتصفح (Manifest V3)**: تفحص DOM المُصيَّر الحيّ للتبويب الذي أنت عليه، بما في ذلك الإطارات iframe التي يمكن الوصول إليها وجذور الظل المفتوحة، وتُبرز النتائج في مكانها، و**تصلح الصفحة لهذا التبويب** بنقرة واحدة (حتى على مواقع لا تملكها)، ويمكنها **الإصلاح التلقائي للمواقع المختارة** في كل زيارة، وتنسخ تقرير JSON.
- **إضافة VS Code**: تُبلّغ عن النتائج في لوحة Problems للملفات المفتوحة من نوع HTML وCSS وMarkdown وVue وSvelte وJSX/TSX (بما في ذلك السلاسل الحرفية لسمات `placeholder`/`title`/`alt`)، وتقدّم إصلاحاً سريعاً (Quick Fix) لكل إصلاح آمن، ويمكنها فحص مساحة العمل، و**إصلاح كل المشكلات الآمنة في ملف** من لوحة الأوامر أو عند الحفظ.
- **خادم اللغة (`bidi-lens-lsp`)**: يتحدث LSP عبر stdio، فتحصل Neovim وHelix وZed وEmacs وJetBrains وغيرها من العملاء على التشخيصات نفسها والإصلاحات السريعة وإجراء المصدر الخاص بإصلاح الكل.

بلا اعتماديات وقت التشغيل. بلا خطوة بناء. Node 20+ لواجهة CLI؛ وChromium 105+ لإضافة المتصفح؛ وVS Code 1.85+ لإضافة VS Code.

```text
tests/fixtures/rtl-tokens.html  6 findings
     5:12    warning  flipped-range  The range “1–9” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.
              fix: If you want left-to-right order, wrap it in <bdi dir="ltr">1–9</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.
   5 │   <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>
     5:56    warning  unisolated-token  "user@example.com" is an LTR token inside RTL text; punctuation and line breaks can reorder it.
              fix: Wrap it in <bdi dir="ltr">user@example.com</bdi>, or put U+2066 before it and U+2069 after it.
   5 │   <p>المدة 1–9 دقائق، والسعر 10–20 دولاراً. راسلنا على user@example.com أو +90 555 123 4567.</p>

✖ 6 warnings in 1 file (scanned 1)
```

## معرض اللقطات

لقطات حقيقية للإضافة أثناء عملها على ملف حقيقي في VS Code وعلى موقع Bidi Lens.

### إضافة VS Code

تشخيصات في لوحة Problems، وإصلاحات سريعة في المحرر، وإصلاح الكل:

![قائمة الإصلاح السريع في Bidi Lens داخل VS Code](https://ha-ni12.github.io/bidi-lens/assets/showcase/vscode-quickfix-en.png)

![إصلاح Bidi Lens لكل المشكلات الآمنة في VS Code](https://ha-ni12.github.io/bidi-lens/assets/showcase/vscode-fix-all-en.gif)

### إضافة المتصفح

فحص موقع Bidi Lens نفسه، وإصلاح الصفحة، ومقارنة قبل / بعد:

![نافذة Bidi Lens المنبثقة تفحص موقع Bidi Lens](https://ha-ni12.github.io/bidi-lens/assets/showcase/popup-website-en.png)

![نافذة Bidi Lens المنبثقة بالعربية](https://ha-ni12.github.io/bidi-lens/assets/showcase/popup-website-ar.png)

![خيار إصلاح الصفحة وقبل / بعد في نافذة Bidi Lens المنبثقة](https://ha-ni12.github.io/bidi-lens/assets/showcase/popup-fix-page-en.gif)

## القواعد

| القاعدة | الخطورة | النطاق | ما تكشفه | الإصلاح | الإصلاح التلقائي |
|---|---|---|---|---|---|
| `page-direction` | error | CLI + DOM | `<html lang="ar">` (أو `fa` أو `ur` أو غيرها) دون `dir="rtl"` أو `dir="auto"` | `dir="rtl"` على `<html>` | كلاهما، عندما يكون `dir` غائباً (يُترك `dir="ltr"` الصريح كما هو) |
| `rtl-block-ltr` | warning | CLI + DOM | كتلة نص عادي معظمها RTL لكنها ترث LTR | `dir="rtl"`، أو `dir="auto"` لمحتوى المستخدم | كلاهما، يضيف `dir="rtl"` |
| `unisolated-token` | warning | CLI + DOM | بريد إلكتروني أو رابط أو نطاق مجرد داخل نص RTL بلا عزل | `<bdi dir="ltr">` أو LRI/PDI | كلاهما |
| `flipped-range` | warning | CLI + DOM | `1–9`، `10 — 20`، `3 - 5`، `1…9`: أرقام تفصلها شرطة محايدة، فيتبع النطاق اتجاه الفقرة | `<bdi dir="ltr">1–9</bdi>` أو LRI/PDI لتثبيته على LTR | لا، إبلاغ فقط؛ اعزل يدوياً إن كان المقصود LTR (انظر الملاحظة أدناه) |
| `flipped-number` | warning | CLI + DOM | `+90 555 123 4567` (بـ `+` بادئة)، ومجموعات أرقام يفصلها فراغ | `<bdi dir="ltr">` أو LRI/PDI | كلاهما |
| `bidi-controls` | error | CLI + DOM | LRI/RLI/FSI/LRE/RLE/LRO/RLO غير مغلق، أو PDI/PDF شارد | أغلق أداة التحكم أو أزلها | كلاهما (يغلق أدوات التحكم غير المغلقة في نهاية النص، ويزيل أدوات الإغلاق الشاردة) |
| `bidi-override` | warning | CLI + DOM | LRO/RLO في النص (فئة Trojan Source من إعادة الترتيب البصري) | أزلها؛ استخدم `<bdi>` أو `dir` | لا، مراجعة يدوية |
| `invalid-dir` | warning | CLI + DOM | `dir="sideways"`، `dir=""` | `ltr` أو `rtl` أو `auto` | كلاهما، يزيل السمة (المتصفحات تتجاهلها على أي حال) |
| `physical-css` | warning | CLI + VS Code | خصائص `left`/`right` الفيزيائية داخل نطاق RTL صريح (`[dir="rtl"]`، `:dir(rtl)`، `[lang="ar"]`، ...) | مكافئات منطقية، مثل `margin-inline-end` | `--fix` في CLI وVS Code (إضافة المتصفح تفحص DOM لا ملفات CSS) |
| `rtl-text-align` | warning | إضافة المتصفح | `text-align: left` المحسوب على كتلة معظمها RTL | `text-align: start` | "إصلاح الصفحة" في المتصفح (`text-align: start` مضمّن)؛ الفاحصات الساكنة لا تراه |

تحتاج `rtl-text-align` إلى النمط المحسوب، لذا توجد في إضافة المتصفح فقط. أما كل ما عداها فمشترك بين جميع الواجهات (إضافة VS Code تستخدم قواعد CLI الساكنة على ملفات HTML وCSS). وفي عمود الإصلاح التلقائي، تعني "كلاهما" كلاً من CLI وإضافة المتصفح؛ وإضافة VS Code تطبّق الإصلاحات الآمنة نفسها من النواة المشتركة.

**ملاحظة حول النطاقات.** مع شرطة محايدة، يتبع `1–9` اتجاه الفقرة، لذا يُقرأ في النص العربي RTL من اليمين إلى اليسار: يبدأ من اليمين، بما يطابق `من 1 إلى 9`. وكثير من القراء العرب يتوقعون ذلك تماماً، وهكذا تعرض ويكيبيديا العربية نطاقات التواريخ والسنوات. أما عزل النطاق فيثبته على LTR (يظهر `1–9` من اليسار إلى اليمين)، بما يطابق طريقة عرض `1-9` بشرطة ASCII. لذلك تشير `flipped-range` إلى خيار اصطلاحي لا إلى خطأ غير مشروط: اترك النطاق كما هو ليسير مع اتجاه RTL، أو استخدم العزل عندما يكون اصطلاح LTR هو المقصود. ولا يلفّ أي مصلّح النطاقات تلقائياً؛ أوقف القاعدة في الإعدادات إن كنت تريد اتجاه RTL دائماً.

## ما يُعدّ خطأً (وما لا يُعدّ)

القواعد ضيقة عن قصد كي يكون للتقرير النظيف معنى:

- **`1-9` بشرطة ASCII آمن** ولا يُبلَّغ عنه. الشرطة من الصنف ES، وتضم الأرقام في تسلسل رقمي واحد، ولا تقلب الاتجاه. أما `1–9` (شرطة en) و`1 — 9` (شرطة em) و`3 - 5` (شرطة بمسافات) و`1…9` و`1...9` فمحايدة بين رقمين، لذا تترتب التسلسلات من اليمين إلى اليسار. وفي القراءة العربية يكون اتجاه RTL هذا هو المقصود غالباً؛ والقاعدة تشير إليه ليختار الكاتب بين اتجاه RTL وعزل LTR (انظر الملاحظة أسفل جدول القواعد).
- **البريد الإلكتروني أو الرابط أو النطاق المنفرد لا يُبلَّغ عنه.** `user@example.com` في سطر مستقل داخل كتلة RTL هو تسلسل LTR واحد لا شيء يعيد ترتيبه مقابله؛ ويُبلَّغ عنه بمجرد أن يحتوي السطح (أو كتلته، عبر عقد نصية شقيقة) على نص RTL. ووضع DOM يطبّق القاعدة نفسها، لذا لا يُعلَّم رابط مجرّد نطاق. أما مجموعات الأرقام والهواتف والنطاقات ذات الشرطة المحايدة فمختلفة: اتجاه الفقرة RTL وحده يعيد ترتيبها، لذا يُبلَّغ عن `444 22 28` داخل `<p>` أو `<a>` مخصّص للهاتف في صفحة RTL بوصفه `flipped-number` ويُعزل حتى إن لم يكن بجانبه أي حرف RTL.
- **الأرقام التي تسبقها نصوص لاتينية في التسلسل نفسه تُترك كما هي.** وفق القاعدة W7 من خوارزمية Unicode ثنائية الاتجاه، تنضم الأرقام التي تلي حروفاً لاتينية إلى تسلسل LTR ذاك: في فقرة RTL، يُعرض `Tel. +90 555 123 4567` و`Bateson, 2003, pp. 96–103` من اليسار إلى اليمين أصلاً ولا يُعلَّم عليهما. أما النسخ المسبوقة بعربية (`اتصل +90 555 123 4567`، `صفحات 96–103 هنا`) فتُعلَّم. والنطاق الذي لا يسبقه حرف قوي يأخذ اتجاه الفقرة ويُعلَّم.
- **المسافة داخل تاريخ أو وقت ليست مجموعة أرقام.** لا يُنتج `05/03/2011 02:03GMT` مجموعة زائفة `2011 02`؛ ومجموعات الأرقام الملامسة لـ `/` أو `:` أو `-` تُتجاهل.
- **التسمية المنفردة ليست نصاً عادياً.** تشترط قاعدة الكتلة كلمتين RTL على الأقل (أو 12 حرف RTL فأكثر). ومبدّل لغة من كلمة واحدة لا يُنبَّه عليه كفقرة.
- **العزل محترم.** تُترك كما هي الرموز داخل أزواج LRI/PDI أو LRE/PDF، وكل ما داخل `<bdi dir="ltr">`، أو عناصر `span` ذات `dir="ltr"`، أو كتل الشيفرة (`pre`، `code`، `kbd`، `samp`)، أو `contenteditable`، أو كتلة لها `dir` صريح (بما في ذلك طرفية بـ `dir="ltr"`).
- **العناصر التابعة التي لها `dir` خاص بها لا تلوّث حاويتها.** صف من الأزرار يكون فيه الزر العربي `dir="rtl"` يُحكم بنصه الخاص، ويُحكم على ذلك الزر منفصلاً.
- **يُستنتج `dir="auto"` من أول حرف قوي**، في وضعي CLI وDOM معاً.
- **لا يُفحص إلا ما يُعرض.** تتخطى CLI الوسوم `script` و`style` و`noscript` و`template` و`title` و`textarea` و`hidden`؛ ويتخطى وضع DOM ما ليس مرئياً (`display: none`، `visibility: hidden`، `hidden`). و`aria-label` يُنطق لا يُعرض، لذا يُستبعد؛ أما السمات المرئية `placeholder` و`title` و`alt` فتُفحص في HTML الساكن وفي JSX/TSX عندما تكون قيمتها سلسلة حرفية.
- **سبب جذري واحد في كل مرة.** إذا أطلقت `page-direction`، يُكتم ضجيج اتجاه الكتل في تلك الصفحة في الوضعين معاً.
- **قاعدة CSS تلتزم نطاقها.** لا تفحص إلا القواعد التي حصرها الكاتب صراحة في RTL. أما الترحيل العام للخصائص الفيزيائية فتغطيه بالفعل [`rtl-lint`](https://www.npmjs.com/package/rtl-lint) و[`bidi-guard`](https://www.npmjs.com/package/bidi-guard)؛ وBidi Lens يكمّلهما لا يكرّرهما.

## CLI

ثبّته من npm أو شغّله دون تثبيت:

```sh
npm install -g bidi-lens     # global CLI
npx bidi-lens .              # or run without installing
```

من نسخة مستنسخة من المستودع، شغّل `node bin/bidi-lens.js [paths...] [options]` (أو `npm link` للحصول على ملف `bidi-lens` التنفيذي).

```sh
node bin/bidi-lens.js [paths...] [options]
```

يمكن أن تكون المسارات ملفات أو مجلدات. تُمرّ المجلدات تكراريًا بحثاً عن `.html` و`.htm` و`.xhtml` و`.css` و`.md` و`.mdx` و`.vue` و`.svelte` و`.jsx` و`.tsx`، مع تخطي المجلدات المخفية ومجلدات البناء والاعتماديات الشائعة (`node_modules`، `.git`، `dist`، `build`، `.next`، `out`، `coverage`، `vendor`، ...).

- **Markdown/MDX**: تُفحص أسطر النص العادي؛ وتُتخطى كتل الشيفرة المسوّرة والشيفرة المضمّنة ووجهات الروابط ووسوم HTML/JSX. وتلفّ الإصلاحات الرموز بـ `<bdi dir="ltr">…</bdi>`.
- **Vue/Svelte**: يُحلَّل القالب كـ HTML (بما في ذلك كتل `<style>`)؛ ويُتخطى محتوى `<script>`.
- **JSX/TSX**: تُحجب سلاسل JS والقوالب الحرفية والتعليقات؛ ويُفحص نص JSX بـ RTL، وتُدرج الإصلاحات `<bdi dir="ltr">…</bdi>` وهو صالح في JSX. وتُفحص أيضاً القيم الحرفية لسمات `placeholder` و`title` و`alt` (`attr="…"`، `attr='…'`، `attr={"…"}`)، مع فك ترميز الكيانات وإعادة ربط الإزاحات بالمصدر؛ وتُتخطى التعبيرات الديناميكية والقوالب الحرفية. ولأن قيمة السمة لا تحتمل وسوماً، تستخدم إصلاحاتها U+2066 / U+2069 داخل القيمة بدل `<bdi>`.
- **HTML**: تُفحص كتل `<style>` وسمات `style="…"` على عناصر RTL بحثاً عن CSS الفيزيائي؛ وتبقى نصوص `script` و`style` و`noscript` و`template` والعقد المخفية والسمات غير المرئية مستبعدة من فحوص النص العادي.

| الخيار | الأثر |
|---|---|
| `--fix` | يعيد كتابة الملفات في مكانها بكل إصلاح آمن، ثم يعيد الفحص ويبلّغ بما تبقى |
| `--fix-dry-run` | يعرض الإصلاحات التي سيطبّقها `--fix` دون كتابة أي شيء |
| `--fix-ranges` | مع `--fix`، يعزل أيضاً النطاقات ذات الشرطة المحايدة إلى LTR (اصطلاح؛ إعداد `fixRanges`) |
| `--json` | تقرير قابل للقراءة آلياً (انظر أدناه) |
| `--sarif` | تقرير SARIF 2.1.0 مع القواعد والمواقع (لفحص الشيفرة) |
| `--baseline <file>` | يكتم النتائج المسجلة في ملف أساس (إعداد `baseline`) |
| `--update-baseline <file>` | يكتب النتائج الحالية في ملف أساس ويخرج بنجاح |
| `--changed-only` | يفحص فقط الملفات المتغيرة في git (المضافة للمرحلة، وغير المضافة للمرحلة، وغير المتتبعة) |
| `--since <ref>` | مرجع git لـ `--changed-only` (الافتراضي `HEAD`؛ يستلزم `--changed-only`) |
| `--trojan-source` | فحص خام لأي ملف بحثاً عن أدوات تحكم bidi مخفية؛ يبلّغ عن أخطاء ولا يعدّل أبداً |
| `--lang <en\|ar>` | لغة المخرجات: الإنجليزية (الافتراضية) أو العربية |
| `--quiet` | يسرد الأخطاء فقط؛ وتبقى الأعداد شاملة للتحذيرات |
| `--max-warnings <n>` | يخرج بالرمز 1 عندما تتجاوز التحذيرات `n` (`-1` يعطّل) |
| `--ignore <name>` | يتخطى اسم مجلد أو مساراً نسبياً أو نمط `*`. قابل للتكرار |
| `--config <file>` | ملف الإعدادات (الافتراضي `bidi-lens.config.json` في مجلد العمل الحالي) |
| `--no-color` / `--color` | يفرض مخرجات بسيطة أو يفرض ألوان ANSI (يحترم أيضاً `NO_COLOR` وكشف TTY) |
| `-h`, `--help` / `-v`, `--version` | مساعدة / إصدار |

تعتمد رموز الخروج على النتائج التي **تبقى** بعد الإصلاح: `0` نظيف (أو ضمن ميزانية التحذيرات)، `1` فشل الفحص، `2` خطأ في الاستخدام أو الإعدادات أو الإدخال/الإخراج.

### الإصلاح التلقائي

يُصلح `--fix` المصدر بدل أن يكتفي بوصف المشكلة:

```sh
bidi-lens ar/ --fix              # rewrite files
bidi-lens ar/ --fix-dry-run      # preview: "would fix ..."
bidi-lens ar/ --fix --max-warnings 0   # fix, then fail if warnings remain
```

ما يفعله كل إصلاح:

- **الرموز ومجموعات الأرقام في النص** (رسائل البريد، الروابط، النطاقات المجردة، أرقام الهواتف، مجموعات الأرقام المفصولة بفراغ) تُلفّ بـ `<bdi dir="ltr">…</bdi>`.
- **الرموز ومجموعات الأرقام داخل قيم السمات** (`placeholder`، `title`، `alt`، في HTML وفي سلاسل سمات JSX/TSX الحرفية) لا تحتمل وسوماً، لذا تُلفّ بـ U+2066 / U+2069 (LRI / PDI).
- **لا يُصلح `flipped-range` تلقائياً افتراضياً.** النطاق ذو الشرطة المحايدة يتبع اتجاه الفقرة؛ ولفّه خيار اصطلاحي. تُبلَّغ القاعدة باقتراح يدوي وتُترك كما هي من `--fix` وإضافة المتصفح وإضافة VS Code. اشترك في عزل LTR بـ `--fix-ranges` أو الإعداد `"fixRanges": true` أو `bidiLens.fixRanges` في VS Code.
- **أدوات التحكم غير المغلقة** تُلحق بها أداة الإغلاق المطابقة في نهاية عقدة النص (أو قيمة السمة)؛ و**أدوات الإغلاق الشاردة** (PDI/PDF بلا فاتح) تُزال. أما التجاوزات (RLO/LRO) فلا يُعاد كتابتها بصمت أبداً: التجاوز المتوازن يبقى تحذيراً يدوياً.
- **`page-direction`** تحصل على `dir="rtl"` على `<html>` عندما يكون `dir` غائباً. أما `dir="ltr"` الصريح في صفحة عربية فيُترك لإنسان، لأن الصفحة ثنائية اللغة قد تكون مقصودة.
- **`rtl-block-ltr`** تحصل على `dir="rtl"` على الكتلة.
- **`invalid-dir`** تزيل السمة؛ فالمتصفحات تتجاهل قيم `dir` غير الصالحة، فلا يتغير شيء بصرياً.
- **`physical-css`** تستبدل الخاصية أو القيمة بمكافئها المنطقي (`margin-left` → `margin-inline-end`، `text-align: left` → `text-align: end`، `float: right` → `float: inline-start`، `left` → `inset-inline-end`، ...).

تُنفَّذ الإصلاحات على مراحل حتى لا يبقى شيء قابل للإصلاح (خمس مراحل على الأكثر)، لأن إصلاحاً واحداً قد يكشف التالي: إضافة `dir="rtl"` إلى كتلة تكشف الرموز غير المعزولة داخلها، وإزالة `dir` غير صالح قد تحوّل `div` إلى كتلة RTL تحتاج اتجاهاً. ولا تُكتب الملفات إلا عندما يتغير محتواها فعلاً، وإصلاح ملف مُصلح سابقاً عملية لا أثر لها.

```text
tests/fixtures/rtl-tokens.html  4 fixes applied, 2 findings
  fixed      unisolated-token  wrap user@example.com in <bdi dir="ltr">
  fixed      flipped-number  wrap +90 555 123 4567 in <bdi dir="ltr">
  fixed      unisolated-token  wrap https://example.org/pricing in <bdi dir="ltr">
  fixed      unisolated-token  wrap example.org in <bdi dir="ltr">
     5:12    warning  flipped-range  The range “1–9” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.
              fix: If you want left-to-right order, wrap it in <bdi dir="ltr">1–9</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.
     5:30    warning  flipped-range  The range “10–20” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.
              fix: If you want left-to-right order, wrap it in <bdi dir="ltr">10–20</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.

✖ 2 warnings in 1 file (scanned 1, 4 fixed)
```

قبل وبعد لسطر واحد (الفقرة ترث `dir="rtl"` من صفحة عربية؛ وفي صفحة LTR يضيف المصلّح أولاً `dir="rtl"` إلى `<p>`):

```html
<!-- page is <html lang="ar" dir="rtl"> -->
<!-- before: the phone can show its + on the wrong side and reorder its groups -->
<p>راسلنا على user@example.com أو +90 555 123 4567.</p>

<!-- after -->
<p>راسلنا على <bdi dir="ltr">user@example.com</bdi> أو <bdi dir="ltr">+90 555 123 4567</bdi>.</p>
```

`<bdi dir="ltr">` يعزل الرمز عن الفقرة المحيطة بـ RTL، بخلاف `<span dir="ltr">` العادي، و`dir="ltr"` يتجاوز القيمة الافتراضية `auto` لـ `bdi` لأن هذه الرموز لا تملك حرفاً قوياً خاصاً بها. ولفّ البريد الإلكتروني إجراء احترازي: فـ `user@example.com` يُعرض أصلاً من اليسار إلى اليمين في هذه الجملة، لكن العناوين التي تبدأ بأرقام أو تنتهي بها (أو تجاور علامات ترقيم وفواصل أسطر) قد يعيد ترتيبها دون عزل، لذا يلفّ المصلّح الصنف كله باتساق. أما النطاقات فتُترك كما كُتبت؛ فاتجاهها خيار اصطلاحي.

القواعد المعطّلة في الإعدادات (`"off"`) لا تُطبّق، والقواعد التي لها تجاوز خطورة تحتفظ بتلك الخطورة في التقرير المتبقي. ويطبع `--fix-dry-run` القائمة نفسها بصيغة `would fix` ولا يكتب أبداً. راجع الفرق (diff) كأي codemod آخر قبل الإيداع.

### التعطيل المضمّن

اكتم نتائج محددة دون تعطيل قاعدة للمشروع كله:

```html
<!-- bidi-lens-disable-next-line unisolated-token -->
<p>راسلنا على user@example.com</p>
<!-- bidi-lens-disable flipped-range -->
<p>المدة 1–9 دقائق.</p>
<!-- bidi-lens-enable -->
```

`bidi-lens-disable-line` يكتم سطر التعليق نفسه. احذف أسماء القواعد لكتم كل القواعد. وتعليقات CSS (`/* bidi-lens-disable-next-line physical-css */`) وتعليقات JSX (`{/* bidi-lens-disable-next-line */}` أو `// bidi-lens-...`) تدعم التوجيهات نفسها. والنتائج المكتومة لا تُصلح تلقائياً.

### خطوط الأساس، والتغييرات فقط، وSARIF، وTrojan Source

```sh
# Record existing findings once, then fail CI only on new ones
bidi-lens . --update-baseline bidi-lens.baseline.json
bidi-lens . --baseline bidi-lens.baseline.json --max-warnings 0

# Lint only files changed in a pull request and emit SARIF
bidi-lens . --changed-only --since origin/main --sarif > bidi-lens.sarif

# Security scan for hidden bidi controls in any source file
bidi-lens src --trojan-source
```

تستخدم بصمات ملف الأساس الملف والقاعدة والرمز/أداة التحكم/الخاصية ونص السطر المطبَّع (لا أرقام الأسطر)، مع أعداد للتكرارات. ويبلّغ `--trojan-source` عن LRM/RLM/ALM والتضمينات والتجاوزات والعوازل وPDF/PDI كأخطاء؛ وهو للقراءة فقط ولا يمكن جمعه مع `--fix`.

يشغّل إجراء GitHub المركّب (`action.yml`) وخطاف ما قبل الإيداع (`.pre-commit-hooks.yaml`) واجهة CLI نفسها.

### خادم اللغة (LSP)

`bidi-lens-lsp` (يُثبَّت مع حزمة npm) خادم LSP بلا اعتماديات يعمل عبر stdio لأي عميل محرر. يدعم مزامنة المستند الكاملة، وينشر التشخيصات لـ HTML وCSS وMarkdown/MDX وVue وSvelte وJSX/TSX، ويقدّم الإصلاحات السريعة، وإصلاح اصطلاح النطاق الصريح غير المفضّل، وإجراء المصدر `source.fixAll.bidiLens`. ويقرأ `bidi-lens.config.json` من جذر مساحة العمل المهيّأة.

مثال لـ Neovim (`init.lua`):

```lua
vim.lsp.start({
  name = "bidi-lens",
  cmd = { "bidi-lens-lsp" },
  root_dir = vim.fs.dirname(vim.fs.find({ "bidi-lens.config.json", ".git" }, { upward = true })[1]),
})
```

### الإعدادات

`bidi-lens.config.json`:

```json
{
  "ignore": ["legacy", "vendor/**"],
  "rules": {
    "physical-css": "off",
    "unisolated-token": "error"
  },
  "maxWarnings": 0,
  "language": "ar"
}
```

قيم القواعد: `"off"`، `"warning"`، `"error"` (وكذلك `"warn"` والأرقام `0`/`1`/`2` بأسلوب ESLint). تُبلَّغ أسماء القواعد غير المعروفة والخطورات غير المعروفة كأخطاء استخدام كي لا تمر الأخطاء المطبعية بصمت دون أثر. و`language` هي `"en"` أو `"ar"`. وأعلام CLI تتجاوز قيم الإعدادات.

### اللغات (الإنجليزية / العربية)

التقرير وأوصاف الإصلاحات ورسائل JSON ونافذة إضافة المتصفح وتشخيصات VS Code متاحة بالإنجليزية والعربية.

- **CLI**: `bidi-lens ar/ --lang ar`، أو اضبط `"language": "ar"` في الإعدادات. الافتراضي هو الإنجليزية. و`--lang` يتجاوز الإعدادات. وتبقى أسماء القواعد والخطورات ومفاتيح JSON وأسماء الخيارات بالإنجليزية كي تظل المخرجات القابلة للقراءة آلياً وسكربتات CI مستقرة؛ ولا يُترجم إلا `message` و`suggestion` و`description` الخاصة بالإصلاح، وهي ما يقرأه الإنسان.
- **إضافة المتصفح**: في النافذة المنبثقة زر لغة (`ع` / `EN`) في الرأس. وعند أول تشغيل تتبع لغة المتصفح (فالمتصفحات العربية تحصل على العربية)، ثم تتذكر اختيارك في `localStorage`. والتحويل إلى العربية يقلب النافذة المنبثقة إلى RTL ويترجم الواجهة والنتائج واقتراحات الإصلاح وJSON المنسوخ.
- **VS Code**: `bidiLens.language` (`auto`، `en`، `ar`) يعرّب رسائل التشخيص وعناوين الإصلاح السريع. و`auto` يتبع لغة عرض VS Code، ثم `language` في `bidi-lens.config.json`، ثم الإنجليزية.

تتبع الأعداد العربية قواعد الجمع العربية (`خطأ واحد`، `خطآن`، `3 أخطاء`، `11 خطأً`)، لا صيغة عامة `n + s`.

### مخرجات JSON

```json
{
  "tool": "bidi-lens",
  "version": "0.5.2",
  "summary": { "files": 1, "errors": 0, "warnings": 6, "total": 6, "fixed": 0 },
  "results": [
    {
      "file": "tests/fixtures/rtl-tokens.html",
      "fixes": [],
      "findings": [
        {
          "rule": "flipped-range",
          "severity": "warning",
          "message": "The range “1–9” uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.",
          "suggestion": "If you want left-to-right order, wrap it in <bdi dir=\"ltr\">1–9</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.",
          "line": 5, "column": 12, "endColumn": 15,
          "text": "  <p>المدة 1–9 دقائق، ...",
          "token": "1–9"
        }
      ]
    }
  ]
}
```

تضيف نتائج CSS حقلاً `selector` يسمّي المحدد المحصور بـ RTL. وتضيف نتائج أدوات التحكم `control` و`controlKind` (`unclosed`، `unmatched-close`، `override`). ومع `--fix` أو `--fix-dry-run`، يحصي `summary.fixed` الإصلاحات المطبَّقة (أو المتاحة)، ولكل نتيجة مصفوفة `fixes` من `{ rule, description }`؛ ثم تحمل `findings` ما تبقى. ومع `--lang ar`، لا تكون بالعربية إلا `message` و`suggestion` و`description` الخاصة بالإصلاح؛ أما أسماء القواعد والخطورات ومفاتيح JSON وقيم `token` فتبقى ثابتة.

## إضافة VS Code

![تشخيصات Bidi Lens في لوحة Problems في VS Code](https://ha-ni12.github.io/bidi-lens/assets/showcase/vscode-overview-en.png)

### التثبيت

ثبّت **Bidi Lens** من [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ha-ni12.bidi-lens): افتح **Extensions** في VS Code (`Ctrl+Shift+X`)، وابحث عن **Bidi Lens**، وانقر **Install**، أو شغّل:

```sh
code --install-extension ha-ni12.bidi-lens
```

أو دون اتصال أو من أحد الإصدارات، نزّل `bidi-lens-0.5.2.vsix` من [إصدار v0.5.2](https://github.com/Ha-ni12/bidi-lens/releases/tag/v0.5.2) وثبّته:

```sh
code --install-extension bidi-lens-0.5.2.vsix
```

أو شغّل **Extensions → … → Install from VSIX…** في VS Code. ومن نسخة مستنسخة، يبني `npm run pack:vscode` الملف `release/bidi-lens-<version>.vsix`.

### ما تفعله

- **التشخيصات** في لوحة Problems للمستندات المفتوحة `.html` و`.htm` و`.xhtml` و`.css` و`.md` و`.mdx` و`.vue` و`.svelte` و`.jsx` و`.tsx` (بما في ذلك المخازن المؤقتة غير المحفوظة)، باستخدام القواعد الساكنة نفسها التي تستخدمها CLI. ويرتبط كل تشخيص بصفحة قاعدته على الموقع. وتُضمّن السلاسل الحرفية لسمات `placeholder` و`title` و`alt` في JSX/TSX.
- **Quick Fix** (مصباح الإصلاح) لكل إصلاح آمن: لف الرموز بـ `<bdi dir="ltr">` (أو U+2066/U+2069 في `placeholder`/`title`/`alt`، في HTML وفي سلاسل سمات JSX/TSX الحرفية)، وإغلاق أدوات تحكم bidi أو إزالتها، وإضافة `dir="rtl"` إلى صفحات RTL وكتلها، وإزالة `dir` غير الصالح، وإعادة كتابة CSS الفيزيائي في نطاقات RTL.
- **Bidi Lens: Fix all safe issues in this file** في لوحة الأوامر وفي قائمة سياق المحرر، أو كإجراء شيفرة `source.fixAll.bidiLens`. وتُبلَّغ `flipped-range` وتجاوزات bidi لكنها لا تتغير تلقائياً أبداً إلا إذا فُعّل `bidiLens.fixRanges`.
- **إصلاح سريع صريح للنطاقات**: إجراء غير مفضّل `wrap … in <bdi dir="ltr">` على تشخيصات `flipped-range` يتيح لك تطبيق اصطلاح LTR عن قصد دون تفعيله لكل إصلاح.
- **Bidi Lens: Scan workspace** يفحص ملفات HTML/CSS/Markdown/Vue/Svelte/JSX/TSX المغلقة في لوحة Problems مع مؤشر تقدم وعدد إجمالي.
- **شريط الحالة** يعرض عدد نتائج الملف النشط (النقر يفتح Problems)، وبجانبه زر **Docs** صغير يفتح دليل الاستخدام بالإنجليزية أو العربية (متاح أيضاً كـ **Bidi Lens: Open documentation**).
- **الإصلاح عند الحفظ** عبر إعداد إجراءات الشيفرة القياسي في VS Code:

  ```json
  { "editor.codeActionsOnSave": { "source.fixAll.bidiLens": "explicit" } }
  ```

### الإعدادات

| الإعداد | الافتراضي | الأثر |
|---|---|---|
| `bidiLens.enable` | `true` | تشغيل التشخيصات والإصلاحات السريعة أو إيقافها. |
| `bidiLens.language` | `auto` | `auto` أو `en` أو `ar` للتشخيصات وعناوين الإصلاح السريع. و`auto` يتبع لغة عرض VS Code، ثم `bidi-lens.config.json`، ثم الإنجليزية. |
| `bidiLens.useConfigFile` | `true` | قراءة `bidi-lens.config.json` من جذر مجلد مساحة العمل. |
| `bidiLens.rules` | `{}` | `off` / `warning` / `error` لكل قاعدة؛ يتجاوز ملف الإعدادات لكل قاعدة. |
| `bidiLens.fixRanges` | `false` | عزل النطاقات ذات الشرطة المحايدة إلى LTR أيضاً عند الإصلاح (اصطلاح). |

تراقب الإضافة `bidi-lens.config.json` وتعيد فحص المستندات المفتوحة عند تغيّره. وهي تعمل محلياً، ولا تُجري أي طلبات شبكة، ولا تعدّل ملفاً إلا عندما تطبّق إصلاحاً أو تفعّل الإصلاح عند الحفظ.

النطاق: نصوص HTML وCSS وMarkdown/MDX وVue وSvelte وJSX/TSX. بلا أنماط محسوبة، لذا تبقى `rtl-text-align` في المتصفح فقط؛ وتُتخطى سلاسل JS وتعليقاتها وشيفرة Markdown. وتغطي التشخيصات المستندات المفتوحة تلقائياً، ويغطي **Scan workspace** الملفات المغلقة عند الطلب. انظر [`vscode/README.md`](vscode/README.md) لملف readme الخاص بالإضافة.

## إضافة المتصفح

### التثبيت (غير محزّم، محلي)

1. افتح `chrome://extensions` (أو `edge://extensions`).
2. فعّل **Developer mode**.
3. اختر **Load unpacked** وحدّد مجلد `extension/` في هذا المستودع.
4. افتح أي صفحة وانقر أيقونة Bidi Lens في شريط الأدوات. تفحص النافذة المنبثقة فوراً.

### ما تفعله

- تحقن ملفات النواة المشتركة باستخدام `chrome.scripting` في التبويب النشط وفي كل إطار يمكن الوصول إليه (الإطارات من المنشأ نفسه دائماً؛ والإطارات من منشأ مختلف عندما تملك الإضافة وصولاً إليها)، ثم تشغّل فاحص DOM على المستند وجذور الظل المفتوحة فيه (بما في ذلك المتداخلة). وتُدمج نتائج كل إطار يمكن الوصول إليه في النافذة المنبثقة، وتتذكر كل نتيجة الإطار الذي جاءت منه. وتُتخطى الإطارات التي لا تستطيع الإضافة الوصول إليها (المعزولة أو ذات المناشئ غير المسموح بها).
- تسرد النتائج في النافذة المنبثقة مع الخطورة والقاعدة والرسالة والإصلاح. والنقر على نتيجة يمرّر إطارها إليها.
- **إصلاح الصفحة** يصلح الصفحة في التبويب الحالي، للمواقع التي لا تملكها: تُحاط الرموز (رسائل البريد، الروابط، الهواتف، مجموعات الأرقام) بـ U+2066 / U+2069 (LRI / PDI) في النص والسمات، وتحصل كتل RTL وصفحاتها على `dir="rtl"`، وتحصل كتل RTL المحاذية لليسار على `text-align: start` مضمّن، وتُغلق أدوات التحكم غير المغلقة وتُزال الشاردة. وتصل الإصلاحات نفسها إلى جذور الظل المفتوحة. وتُبلَّغ النطاقات ذات الشرطة المحايدة لكنها تُترك كما كُتبت، ولا يُعاد كتابة التجاوزات أبداً. ولكل نتيجة قابلة للإصلاح زر **Fix** خاص بها في النافذة المنبثقة، يصلح تلك النتيجة فقط ويسجلها في سجل قبل / بعد نفسه. وتُوجَّه الإصلاحات لكل نتيجة و**إصلاح الصفحة** إلى الإطار الذي يملك كل نتيجة، فيُصلح كل إطار يمكن الوصول إليه في مكانه. ثم تعيد النافذة المنبثقة الفحص وتسرد كل ما يحتاج تدخلاً بشرياً (مثل التجاوزات). ولا يُحفظ شيء: إعادة تحميل التبويب تعيد الصفحة الأصلية.
- **مبدّل قبل / بعد**: بعد تسجيل إصلاح يدوي، يظهر عنصر تحكم مقسّم في صف الأعداد. و**قبل** يستعيد النص والسمات والأنماط المضمّنة الأصلية في مكانها (بلا إعادة تحميل) ويسرد النتائج الأصلية مجدداً؛ و**بعد** يعيد تطبيق الإصلاحات نفسها. ويُطبَّق المبدّل على كل إطار أُصلح، معاً. ويعيش السجل في عالم سكربت المحتوى لكل إطار، فينجو من إغلاق النافذة المنبثقة وإعادة فتحها حتى تعيد الصفحة التحميل أو يتولى الإصلاح التلقائي الأمر. ولا تُسجَّل مراحل الإصلاح التلقائي، لأن المراقب سيعيد إصلاح صفحة متراجعة فوراً.
- **وضع الموقع** (لكل موقع): عنصر تحكم مقسّم في النافذة المنبثقة يضبط ما يفعله Bidi Lens على المنشأ الحالي: **إيقاف** أو **إصلاح تلقائي** أو **فرض RTL**. واختيار الإصلاح التلقائي أو فرض RTL يطلب من Chrome وصولاً إلى ذلك الموقع فقط (إذن مضيف اختياري)، ويخزّن `{ mode }` في `chrome.storage.sync` ويسجل سكربت محتوى صغيراً لذلك المنشأ:
  - **الإصلاح التلقائي** يصلح الصفحة المفتوحة فوراً، ويعمل سكربت المحتوى الخاص به في كل إطار يمكن للإضافة الوصول إليه. وفي الزيارات اللاحقة تُصلح الصفحة أثناء تحميلها، وتبقي مراقبات التغيير (mutation observers) على المستند وعلى كل جذر ظل مفتوح إصلاح العقد المضافة وتغيّرات النص في المكان (تطبيقات SPA، والتمرير اللانهائي، والعناصر المخصصة) بمهلة 250 مللي ثانية، وتفحص الشجرات المتغيرة فقط. وتُراقب جذور الظل للعناصر المضافة لاحقاً عند ظهورها. ولا تُسجَّل مرحلته في سجل قبل / بعد لأن المراقب سيعيد إصلاح صفحة متراجعة فوراً.
  - **فرض RTL** يضبط `direction: rtl !important` مضمّناً على `<html>` و`<body>` عبر CSSOM (كي لا تستطيع CSP الخاصة بـ `style-src` في الصفحة منعه) دون إعادة كتابة أي نص، في كل إطار يمكن للإضافة الوصول إليه، ويعمل سكربت المحتوى الخاص به عند `document_start` كي لا تومض الصفحة من اليسار إلى اليمين. والعناصر التي لها `dir` صريح خاص بها (كتل الشيفرة، والودجات المضمّنة) تحتفظ به. والتحويل إلى إيقاف يستعيد القيم المضمّنة السابقة.
  - **إيقاف** يوقف المراقب أو يزيل الاتجاه المفروض في التبويب المفتوح، ويزيل الوضع المخزّن، ويلغي تسجيل السكربت، ويسقط إذن الموقع الضيق. وتبقى الإصلاحات المطبَّقة بالفعل على التبويب المفتوح حتى تعيد التحميل.
- **الإصلاح التلقائي افتراضياً** (عام، معطّل افتراضياً): مربع اختيار في النافذة المنبثقة يفعّل الإصلاح التلقائي لكل موقع http(s) جديد. وتفعيله يطلب إذن المضيف الاختياري الواسع (`http://*/*`، `https://*/*`) ويسجل سكربت محتوى واحداً لكل مواقع http(s)؛ ثم تستخدم المواقع التي ليس لها وضع مخزّن الإصلاح التلقائي، بينما يتجاوز **إيقاف** أو **فرض RTL** لكل موقع الافتراضي. وإيقافه يزيل المنح الواسع والسكربت العام؛ وتواصل الأوضاع الصريحة لكل موقع العمل عندما تبقى مناشئها الضيقة، وإلا طُلب من Chrome تلك المناشئ في النقرة نفسها ونُظّف أي منها ما زال مرفوضاً. وإذا ألغيت الوصول الواسع في إعدادات إضافات Chrome، يعيد فتح النافذة المنبثقة التالي إيقاف الإعداد.
- **تصدير / استيراد الإعدادات** في التذييل: ينزّل ملف `bidi-lens-settings.json` أو يستعيده، مع علم الإصلاح التلقائي افتراضياً العام وأوضاع المواقع. وتُسجَّل الأوضاع المستوردة عند توفر الوصول؛ وتُتخطى المواقع التي لا وصول لها.
- **رابط المساعدة** في التذييل يفتح دليل الاستخدام والتوثيق بلغة النافذة المنبثقة (الإنجليزية أو العربية) في تبويب جديد.
- زر اللغة في الرأس: يبدّل النافذة المنبثقة بين الإنجليزية والعربية (تخطيط RTL)، ويحفظ الاختيار، ويتبع لغة المتصفح عند أول تشغيل. وفي العربية، تُعزل شظايا الشيفرة داخل الرسائل واقتراحات الإصلاح بـ `<bdi dir="ltr">` كي تحافظ الوسوم وشظايا الشيفرة على ترتيبها.
- تتبع النافذة المنبثقة نظام تصميم المحفظة على خلفية شبه سوداء بحدود رفيعة، وبيانات وصفية بخط أحادي المسافة، وخطوط النظام فقط، وسمة فاتحة عبر `prefers-color-scheme`، ودعم تقليل الحركة، ولوحة ألوان مستمدة من الشعار (أزرق `#0052cc` / أزرق فاتح `#5aa9ff`، وأخضر `#00c853` / `#00e676`). وتأتي الزوايا المستديرة من إطار عرض شفاف بسطح `.app` مستدير.
- تُبرز النتائج في الصفحة: تستخدم نتائج مستوى النص واجهة CSS Custom Highlight API (كهرماني للتحذيرات، وأحمر للأخطاء)، وتحصل نتائج مستوى العنصر على حدود ينسّقها `<style>` صغير يُدرج في كل مستند أو جذر ظل يحتوي واحدة. ولا يبقى شيء بعد مسح الإبرازات.
- **Copy JSON** يضع `{ page: { title, url }, findings }` في الحافظة.
- الصفحات المقيّدة (`chrome://`، وWeb Store، وصفحات الإضافات) تُنتج رسالة خطأ بسيطة بدل الانهيار.
- إعادة الفحص عند الطلب بـ **Scan page**.

### الأذونات والخصوصية

- `activeTab` و`scripting`: حقن النواة عند فتح النافذة المنبثقة والنقر على Scan أو Fix page، وتطبيق وضع موقع على التبويب المفتوح.
- `storage`: تذكّر أوضاع المواقع وإعداد "الإصلاح التلقائي افتراضياً" (ولا شيء غير ذلك).
- **أذونات المضيف الاختيارية** (`http://*/*`، `https://*/*`): لا يُمنح شيء عند التثبيت. ويُطلب منشأ ضيق لكل موقع فقط عند اختيار الإصلاح التلقائي أو فرض RTL لذلك الموقع، ويُزال عند اختيار إيقاف. وتُطلب مناشئ http(s) الواسعة فقط عند تحديد "الإصلاح التلقائي افتراضياً"، وتُزال عند إلغاء تحديده (وتحتفظ المواقع الصريحة بمناشئها الضيقة حيث يحتفظ بها Chrome). ولا يوجد سكربت محتوى `<all_urls>` في المانيفست.
- بلا عامل خلفية، وبلا طلبات شبكة. كل شيء يحدث محلياً في التبويب؛ والمخرج الوحيد هو ما تنسخه إلى الحافظة.

### لماذا فاحص DOM إذا وُجدت CLI؟

مصدر الخادم وDOM المُصيَّر يختلفان أكثر مما ينبغي: يجب استنتاج `dir="auto"`، وقد تضبط الأنماط `direction` دون سمة `dir`، و`text-align` المحسوب غير مرئي للفحص الساكن، وتجمّع تطبيقات SPA النص في وقت التشغيل. ووضع DOM يقرأ ما استنتجه المتصفح فعلاً. والمقايضة أن نتائجه تحمل محدد CSS ومقتطفاً بدل سطر المصدر، ولهذا تبقى CLI موجودة لأجل CI.

### حزمة Firefox

يبني `npm run pack:firefox` الملف `release/bidi-lens-firefox-<version>.zip` لأجل Firefox 142+ (MV3، معرّف Gecko `bidi-lens@ha-ni12.github.io`، `data_collection_permissions: none`). ويحوّل `compat.js` نطاق `browser` القائم على الوعود في Firefox إلى `chrome` للنافذة المنبثقة وسكربتات المحتوى، ويقرأ `autofix.js` التخزين بالوعود. وتجتاز الحزمة `web-ext lint` بـ 0 أخطاء/تحذيرات وتُحمَّل كإضافة مؤقتة في Firefox 162 بوضع headless؛ ولا يزال اختبار النافذة المنبثقة تفاعلياً في Firefox يدوياً.

## القيود

- **`dir` يُقرأ من الترميز فقط.** اتجاه CSS `direction` / `unicode-bidi` الذي يغيّر اتجاه كتلة دون سمة `dir` لا تراه إلا إضافة المتصفح.
- **محلل HTML متسامح لا مكتمل المواصفة.** يتعامل مع التعليقات وعناصر النص الخام (`script`، `style`، `textarea`، ...) والعناصر الفراغية والإغلاق الضمني لـ `p`/`li`/خلايا الجدول والكيانات المسمّاة والرقمية. وقد يزيح التداخل المشوّه سطراً مُبلَّغاً عنه أو يفوّت بنية. ووضع DOM هو الوضع الدقيق.
- **الإصلاح التلقائي آلي ومحدود النطاق.** يصلح `--fix` القواعد المدرجة في الجدول ولا شيء غيرها. أما التجاوزات والنطاقات ذات الشرطة المحايدة و`dir="ltr"` الصريح على `<html>` و`text-align` المحسوب وأي شيء يولّده JavaScript فتُترك لإنسان. راجع الفرق كأي codemod قبل الإيداع.
- **"إصلاح الصفحة" لكل تبويب ومؤقت.** يغيّر DOM الحيّ للتبويب الحالي فقط؛ فالزوار الآخرون ومصدر الموقع لا يتأثران، وإعادة التحميل تعيد الصفحة الأصلية، وقد يلغي إطار عمل يعيد عرض النص أثره (انقر إصلاح الصفحة مجدداً، أو فعّل الإصلاح التلقائي للموقع). ويعيد مبدّل قبل / بعد تشغيل جلسة الإصلاح المسجلة؛ ولا يتراجع عن تعديلات أجرتها الصفحة نفسها بعد الإصلاح. ولا يمكنه تغيير ملفات CSS الخارجية؛ بل يصلح المحاذاة بضبط `text-align: start` مضمّن.
- **الإطارات من منشأ مختلف تحتاج وصولاً للمضيف.** تفحص النافذة المنبثقة والإصلاح التلقائي الإطار الأعلى وكل إطار فرعي من المنشأ نفسه؛ وتُضمّن الإطارات الفرعية من منشأ مختلف عندما تكون الإضافة قد مُنحت وصولاً إليها (وضع لكل موقع لذلك المنشأ، أو الوصول العام الاختياري خلف "الإصلاح التلقائي افتراضياً"). وتُتخطى الإطارات التي لا تستطيع الإضافة الوصول إليها، مثل الإطارات المعزولة بمنشأ مبهم. ولا يستطيع الإصلاح التلقائي تعديل ملفات CSS الخارجية، وتحويل موقع إلى إيقاف أو فرض RTL لا يتراجع عن إصلاحات طُبقت على التبويب المفتوح حتى تعيد التحميل.
- **لا تُفحص إلا جذور الظل المفتوحة.** جذور الظل المغلقة (`attachShadow({ mode: "closed" })`) غير قابلة للوصول بحكم التصميم. أما المفتوحة فتُفحص وتُصلح، بما في ذلك المتداخلة؛ وتُبرز النتيجة داخلها وتُحدَّد في مكانها وتُوجَّه إلى الإطار الذي يملكها.
- **فرض RTL مفتاح اتجاه صريح لا إصلاح bidi.** يضبط `direction: rtl` على `html` و`body`؛ والكتل التي تثبّت `direction`/`dir` الخاصة بها، ومشكلات مستوى الرمز (النطاقات، رسائل البريد غير المعزولة، أدوات التحكم)، لا تتأثر. استخدم الإصلاح التلقائي أو إصلاح الصفحة لتلك. و"الإصلاح التلقائي افتراضياً" يمنح وصولاً إلى كل مواقع http(s) حتى توقفه أو تلغيه في إعدادات Chrome؛ وأوضاع المواقع الفردية تحافظ على نموذج المنح الضيق.
- **JSX/TSX وVue وSvelte تُفحص كنص لا كمُصرَّفة.** تُحجب سلاسل JSX/TSX الحرفية والقوالب الحرفية والتعليقات؛ ويُفحص نص JSX بـ RTL والسلاسل الحرفية للسمات (`placeholder`، `title`، `alt`). أما تعبيرات السمات الديناميكية وسمات القوالب الحرفية والنص المبني وقت التشغيل فتُترك لإضافة المتصفح التي تقرأ DOM المُصيَّر. وتُفحص MDX بقواعد Markdown. وتغطي إضافة المتصفح مكتبات المكونات المُصيَّرة.
- **تشخيصات VS Code تغطي المستندات المفتوحة؛ وScan workspace يغطي الملفات المغلقة عند الطلب.** يقرأ الملفات من القرص عند تشغيله ولا يواصل مراقبتها. وتحتاج `rtl-text-align` إلى أنماط محسوبة فتبقى في إضافة المتصفح.
- **قاعدة CSS ضيقة عن قصد.** لا تُفحص إلا المحددات المحصورة صراحة في RTL. وتُمرّ القواعد العامة (`@media`، `@supports`، `@layer`، ...)؛ وتُتخطى `@keyframes`، والقواعد المتداخلة داخل محدد لا تُحلّ مقابل محددها الأب.
- **كشف الرموز استكشافي.** تتطلب النطاقات المجردة قائمة TLD معروفة. وأنماط البريد والرابط والهاتف الدولي ومجموعات الأرقام محافظة عن قصد، لكن النصوص غير المعتادة قد تمر أو تُعلَّم. استخدم الإعدادات لكتم قاعدة لا تناسب محتواك.

## التحزيم والإصدار

```sh
npm run pack:extension   # validate extension/ and build release/bidi-lens-extension-<version>.zip
npm run pack:vscode      # stage the shared core and build release/bidi-lens-<version>.vsix
npm run pack:firefox     # build release/bidi-lens-firefox-<version>.zip (Firefox MV3)
npm run release          # Chrome zip + Firefox zip + VS Code VSIX + npm tarball
```

- حزمة zip لإضافة المتصفح هي ملف الرفع إلى Chrome Web Store (أو فك الضغط / Load unpacked لتثبيت محلي). وتحتوي ملفات التشغيل فقط؛ وتُستبعد مصادر أيقونات SVG.
- تجمع حزمة VSIX الخاصة بـ VS Code النواة المشتركة تحت `vscode/vendor/` (مولّدة ومتجاهلة في git) وتُرفق بإصدار GitHub.
- حزمة Firefox هي حزمة تحميل مؤقت/AMO: يحصل المانيفست على معرّف Gecko (`bidi-lens@ha-ni12.github.io`، الحد الأدنى Firefox 142) ويحوّل `compat.js` نطاق `browser` القائم على الوعود إلى `chrome` للنافذة المنبثقة وسكربتات المحتوى.
- يفشل المحزّم إذا اختلف إصدار المانيفست عن `package.json`، أو تجاوز وصف المانيفست 132 حرفاً، أو أشار المانيفست / النافذة المنبثقة إلى ملف مفقود.
- نصوص قائمة المتجر ومبررات الأذونات في `STORE_LISTING.md`؛ وسياسة الخصوصية في `PRIVACY.md`؛ والسجل في `CHANGELOG.md`.
- سكربت الإصدار يبني المخرجات فقط: `npm publish` والرفع إلى Chrome Web Store والنشر في VS Code Marketplace خطوات يدوية. و`release/` متجاهل في git.

## التطوير

```sh
npm test             # unit + CLI tests (node:test, no dependencies)
npm run self         # dogfood: lint the extension's own HTML
npm run e2e          # real-browser check (see below)
npm run test:vscode  # real VS Code extension-host check (temp profile; needs `code` on PATH or VSCODE_BIN)
npm run bench        # ~1 MB HTML lint/fix timing (informational)
```

بلا اعتماديات وقت تشغيل؛ و`node:test` هو إطار الاختبار الوحيد.

### البنية

```text
bin/bidi-lens.js        CLI entry point
bin/bidi-lens-lsp.js    LSP server entry point
src/lsp.js              zero-dependency LSP server (stdio, diagnostics, code actions)
src/cli.js              argument parsing, discovery, config, exit codes
src/core/browser.js     loads the shared classic scripts for Node
src/core/html.js        tolerant HTML tokenizer/tree, direction resolution, raw offsets, HTML fixes
src/core/css.js         RTL-scoped CSS physical-property scanner and fixes
src/core/fix.js         edit application, multi-pass fixing, rule config filtering, file-type routing
src/core/config.js      shared bidi-lens.config.json parser (CLI + VS Code)
src/core/suppressions.js inline bidi-lens-disable/enable directives
src/core/markdown.js    Markdown/MDX prose scanner
src/core/jsx.js         JSX/TSX text and literal attribute-string scanner (masks strings and comments)
src/core/trojan.js      raw hidden-control scan (--trojan-source)
src/core/baseline.js    baseline fingerprints and filtering
src/format/sarif.js     SARIF 2.1.0 output
src/format/pretty.js    terminal output with code frames and fix lists
src/format/json.js      JSON report
extension/core/*.js     shared rule engine (classic scripts, no build step)
  chars.js              script detection, direction helpers, control names
  i18n.js               English / Arabic catalog for findings, fixes, popup and CLI
  tokens.js             token extraction, isolated ranges
  controls.js           bidi control balance
  rules.js              rule metadata + text surface / block rules
  dom.js                live DOM scanner, scoped fixer, highlights, focus (extension only)
extension/autofix.js    per-site mode content script (auto-fix observer + scoped fixes, Force RTL style, storage sync)
extension/popup.*       popup UI
extension/icons/        icon sources (icon.svg, icon-small.svg) and PNG exports
                        16/32 = simplified toolbar variant, 48/64/128 = full artwork
extension/manifest.json MV3 manifest
vscode/                 VS Code extension (CommonJS entry + pure adapter + manifest)
  package.json          manifest: commands, settings, activation events, NLS
  extension.cjs         activation, diagnostics, code actions, commands
  adapter.cjs           pure finding -> diagnostic/quick-fix conversion (unit-tested)
  test/runTests.cjs     integration checks run inside the VS Code extension host
  vendor/               generated at pack/test time (git-ignored): shared core as ESM
tests/                  node:test suites and fixtures
scripts/e2e-browser.mjs browser end-to-end check
scripts/pack-extension.mjs  validates extension/ and builds the release zip (zero deps)
scripts/pack-vscode.mjs     stages the shared core and builds the VSIX
scripts/test-vscode.mjs     launches VS Code with temp profile dirs and runs the integration checks
scripts/bench.mjs           informational benchmark on a generated ~1 MB document
action.yml, .pre-commit-hooks.yaml, .github/workflows/  CI, release, action and hook integration
docs/                   static project website (English + Arabic), served by GitHub Pages from /docs
release/                generated artifacts (git-ignored)
```

محرك القواعد سكربتات كلاسيكية عادية معلّقة على `globalThis.BidiLens`، لذا تحقن الإضافة الملفات نفسها في الصفحات ويستوردها Node دون أي مجمّع.

### فحص شامل من الطرف إلى الطرف

يشغّل `npm run e2e` متصفحاً حقيقياً عبر بروتوكول DevTools (باستخدام `fetch` و`WebSocket` المدمجين في Node، بلا حزمة Playwright) ويتحقق من:

1. **فاحص DOM** على صفحات حيّة: مجموعة عيّنات الاختبار، وصفحة بقواعد خاصة بـ DOM (`rtl-text-align`، والظهور، و`dir="auto"`)، وصفحة تعيش نتائجها في جذور ظل مفتوحة (نص، وسمات، وجذور متداخلة، وإبرازات، وحدود، وإصلاحات)، وصفحة أعمال عربية يجب أن تعود نظيفة.
2. **مصلّح DOM** على صفحة حيّة: عزل رموز النص والسمات، وإغلاق أداة تحكم غير مغلقة، وإزالة أداة تحكم شاردة، وترك التجاوز كما هو، والمرحلة الثانية بلا أثر.
3. **النافذة المنبثقة الفعلية للإضافة**: يفتح نافذة الإجراء المنبثقة، ويتحقق من عرض النتائج، ومن وصول إبرازات مستوى العنصر إلى الصفحة، ومن عمل معالج النقر للتركيز، ومن إعطاء **Copy JSON** ملاحظات، ومن تحويل مبدّل الإنجليزية/العربية للنافذة إلى RTL وعودتها، ومن إصلاح **Fix page** لـ DOM الحيّ وإعادة فحص نظيف، ومن استعادة مبدّل **قبل / بعد** لـ DOM نفسه بالضبط وإعادة تطبيقه (ومن نجاته من إعادة فتح النافذة المنبثقة)، ومن مسح إعادة التحميل للسجل واستعادتها للنتائج الأصلية، ومن تقرير صفحة نظيفة بأنها نظيفة، ومن ظهور خطأ الصفحة المقيّدة في `chrome://version/`. ويجري فحص إمكانية الوصول بالإنجليزية والعربية (الأسماء المتاحة للوصول، و`alt` للصور، وتسميات المدخلات، و`lang`/`dir`، وتباعد حروف صفري، وبلا تجاوز أفقي، وعزل الشظايا اللاتينية).
4. **الإطارات iframe**: النافذة المنبثقة على صفحة بها إطارات فرعية من المنشأ نفسه ومن منشأ مختلف تدمج نتائج كل الإطارات، وتوجّه **Fix** الخاص بكل نتيجة إلى الإطار المالك وحده، وتصلح بقية الإطارات بـ **Fix page**، وتبدّل كل إطار معاً بـ **قبل / بعد**.
5. **أوضاع الموقع والإصلاح التلقائي**: يحوّل موقعاً من إيقاف إلى إصلاح تلقائي، ويتحقق من سكربت المحتوى المسجل والإعداد المخزّن، ويتأكد من إصلاح الصفحة المفتوحة، ويضيف عقدة داخل المستند وداخل جذور ظل مفتوحة، ويغيّر النص في المكان في كليهما (كل ذلك يصلحه المراقبون المحصورون)، ويصلح سمة على عنصر جديد، ويعيد التحميل للتأكد من تشغيل الإصلاح التلقائي عند تحميل الصفحة؛ ويحوّل إلى فرض RTL ويتحقق من تسجيل `document_start`، ومن الاتجاه المضمّن على `html`/`body`، ومن توقف مراقبي المستند وجذر الظل؛ ويحوّل إلى إيقاف ويتحقق من زوال التسجيل/الإعداد ومن استعادة إعادة التحميل للنص؛ ويفعّل **الإصلاح التلقائي افتراضياً**، ويتحقق من التسجيل العام والإصلاح عند التحميل دون إعداد لكل موقع، ويتحقق من أن إيقافاً لكل موقع يتجاوز الافتراضي وأن إصلاحاً تلقائياً صريحاً يبقى بعد إيقاف الافتراضي، ثم ينظّف. وتتحقق كتلة منفصلة من فرض RTL على صفحة LTR (ينقلب `direction` المحسوب على `html`/`body`، وينجو من إعادة التحميل، ويعيده الإيقاف).

يستخدم الاختبار نسخة مؤقتة من `extension/` بإضافات خاصة بالاختبار: عامل خدمة صغير (ليستطيع السكربت استدعاء `chrome.action.openPopup()`) وأذونات مضيف لخادم الاختبار المحلي ولمناشئ http(s) (بديلاً عن الأذونات الاختيارية التي يمنحها مستخدم حقيقي عبر مطالبة Chrome: `activeTab` عند النقر على شريط الأدوات، والوصول لكل موقع، والمنح العام خلف "الإصلاح التلقائي افتراضياً"). والإضافة المشحونة دون تغيير.

المتصفحات: يبحث السكربت عن Chromium الخاص بـ Playwright، أو Chromium النظام، أو Chrome for Testing (و`CHROME_PATH` يتجاوز). ويتجاهل Chrome التجاري 137+ الخيار `--load-extension` في سطر الأوامر، لذا لا يمكنه تشغيل مرحلة الإضافة؛ ولا يزال التحميل اليدوي غير المحزّم في `chrome://extensions` يعمل.

يشغّل `npm run test:vscode` تجهيز الإضافة ويفتح VS Code المثبَّت بمجلدي `--user-data-dir` و`--extensions-dir` مؤقتين، فلا يُمس ملفك الشخصي أبداً. ويعمل `vscode/test/runTests.cjs` في مضيف الإضافة الحقيقي ويتحقق من التشخيصات على عيّنة HTML، وتطبيق الإصلاح السريع، وإصلاح الكل، والإصلاح عند الحفظ عبر `source.fixAll.bidiLens`، وإعدادات القواعد ومفتاح التفعيل، والتعريب العربي، وقراءة `bidi-lens.config.json` ومراقبته، وتشخيصات CSS وإصلاح الكل، ومن بقاء الملفات غير المدعومة دون مساس. ويكتب مضيف الاختبار تقرير JSONL ويشترط المشغّل علامة إنجاز، فلا يمكن الخلط بين نجاح وCLI يعود قبل انتهاء الاختبارات. وتحمي الفحوص أيضاً من خطاف الإغلاق التلقائي للوسوم في HTML في VS Code الذي قد يحقن وسم إغلاق شارداً بعد التعديل.

## أعمال سابقة

- [`BiDi`](https://chromewebstore.google.com/detail/bidi/maeehdhikmgcanijjfbfpmjboekddcdm) ([ekrako/bidi](https://github.com/ekrako/bidi), MIT): مبدّل اتجاه لكل موقع (`None` / `Auto` / `Full RTL`) يضبط الاتجاه على العناصر ذات الأغلبية RTL. ويغطي Bidi Lens وضعي الإصلاح التلقائي / فرض RTL المتداخلين لكل موقع، لكنه فاحص ومصلّح تلقائي محافظ أولاً: نتائج وتقارير، وإصلاحات bidi على مستوى الرمز (عوازل، وأدوات تحكم، وتجاوزات)، وإبلاغ عن اتجاه النطاقات، وفرق قبل / بعد، وواجهة عربية، وCLI وإضافة VS Code للمحررات وCI.
- [`rtl-lint`](https://www.npmjs.com/package/rtl-lint): خصائص CSS/Tailwind الفيزيائية، و`dir`، والأيقونات.
- [`bidi-guard`](https://www.npmjs.com/package/bidi-guard): قواعد CSS/البنية لـ React وNext وVue وSvelte وTailwind، مع إصلاح تلقائي.
- `rtlcheck`: تدقيق تخطيط/تجاوز قائم على Playwright.

Bidi Lens هو النظير على مستوى المحتوى: ترتيب القراءة، والنطاقات المفصولة بعلامات محايدة، والرموز غير المعزولة، وتوازن أدوات التحكم، والشريحة الضيقة من CSS حيث يجعل نطاق RTL الصريح الخاصية الفيزيائية خطأً.

## الترخيص

MIT

</div>
