/* Bidi Lens — English / Arabic message catalog.
 *
 * Classic script on purpose: the popup loads it with a <script> tag and Node
 * imports it through src/core/browser.js. The rule engine keeps producing
 * English strings (and structured fields); this module re-renders a finding
 * or fix in the chosen locale at the display layer.
 */
(function (global) {
  "use strict";

  var NS = (global.BidiLens = global.BidiLens || {});

  var STRINGS = {
    en: {
      "scan": "Scan page",
      "scanning": "Scanning\u2026",
      "checkingTab": "Checking this tab\u2026",
      "thisTab": "This tab",
      "emptyInitial": "Open a page, then scan. Findings are highlighted in place.",
      "clean": "No bidi issues found on this page.",
      "scanFailed": "Scan failed.",
      "copy": "Copy JSON",
      "copied": "Copied",
      "fixButton": "Fix all",
      "fixWarningsButton": "Fix warnings",
      "fixErrorsButton": "Fix errors",
      "fixOne": "Fix",
      "fixOneLabel": "Fix this finding",
      "exportSettings": "Export settings",
      "importSettings": "Import settings",
      "settingsExported": "Settings exported.",
      "settingsImported": "Settings imported.",
      "settingsImportSkipped": "Settings imported; {n} site(s) skipped (no access).",
      "settingsImportFailed": "Could not import settings.",
      "settingsInvalid": "Not a Bidi Lens settings file.",
      "fixing": "Fixing\u2026",
      "fixDone": "Fixed {fixed} in this tab.",
      "fixRemaining": "Remaining for manual review: {remaining}.",
      "fixCompare": "Use Before / After to compare; reload to discard the fixes.",
      "fixViewBefore": "Showing the page before fixes. Switch to After to see the result.",
      "fixViewFailed": "Could not switch the page view.",
      "fixNone": "No automatic fixes are available for these findings.",
      "fixFailed": "Could not apply fixes on this page.",
      "before": "Before",
      "after": "After",
      "compareLabel": "Compare before and after fixes",
      "siteLabel": "This site",
      "siteModeLabel": "Site mode",
      "modeOff": "Off",
      "modeAuto": "Auto-fix",
      "modeRtl": "Force RTL",
      "autoDefaultLabel": "Auto-fix by default",
      "autoDefaultTitle": "Auto-fix new http(s) sites automatically. Asks for access to all sites.",
      "autoOnHint": "Auto-fix is on for this site. New content is fixed as it appears.",
      "autoOffHint": "Site mode is off for this site. Reload to restore the original page.",
      "rtlOnHint": "Force RTL is on for this site. Reload to restore the original page.",
      "autoDefaultOnHint": "Auto-fix by default is on. New sites are fixed automatically.",
      "autoDefaultOffHint": "Auto-fix by default is off. Reload open pages to restore them.",
      "autoDenied": "Site access was not granted, so the setting was not changed.",
      "autoFailed": "Could not change the site setting.",
      "hintInitial": "No data leaves the browser.",
      "hintFindings": "Highlighted in the page. Click a finding to scroll to it.",
      "clickToScroll": "Click to scroll to it",
      "fixPrefix": "fix: ",
      "sev.error": "error",
      "sev.warning": "warning",
      "langSwitch": "Switch language",
      "helpLabel": "Help",
      "helpTooltip": "Open the Bidi Lens usage guide and documentation.",
      "err.offLimits": "This page is off limits to extensions. Try a normal http(s) page.",
      "err.noTab": "No active tab to scan.",
      "err.clipboard": "Clipboard is blocked. Select the popup text instead.",

      "cli.fixLabel": "fix: ",
      "cli.atLabel": "at:  ",
      "cli.headingFixesApplied": "{n} fixes applied",
      "cli.headingFixesAvailable": "{n} fixes available",
      "cli.headingFindings": "{n} findings",
      "cli.clean": "No bidi issues found in {files}.",
      "cli.cleanFixed": "{n} issues fixed. ",
      "cli.cleanAvailable": "{n} fixes available. ",
      "cli.scanned": "scanned {n}",
      "cli.inFiles": "in {files}",
      "cli.extraFixed": ", {n} fixed",
      "cli.extraAvailable": ", {n} fixable",
      "vscode.fixAll": "Fix all safe issues in this file",
      "vscode.fixed": "Bidi Lens: fixed {n} issue(s).",
      "vscode.noFixes": "Bidi Lens: no safe fixes to apply.",
      "vscode.configError": "Bidi Lens: ignoring {file}: {message}",
      "vscode.workspaceScanned": "Bidi Lens: scanned {files} files, {findings} findings.",
      "vscode.statusClean": "Bidi Lens: clean",
      "vscode.statusCount": "Bidi Lens: {n}",
      "vscode.statusTooltip": "Bidi Lens findings in this file. Click to open Problems.",
      "vscode.helpLabel": "$(book) Docs",
      "vscode.helpTooltip": "Open the Bidi Lens documentation and usage guide.",

      "rule.page-direction": "The page language is \"{lang}\", but {detail} The page renders left-to-right.",
      "rule.page-direction.dirMissing": "no dir is set on <html>.",
      "rule.page-direction.dirLtr": "dir=\"ltr\" is set on <html>.",
      "rule.page-direction.suggestion": "Set dir=\"rtl\" on <html>.",
      "rule.rtl-block-ltr": "This block is mostly right-to-left but inherits left-to-right direction.",
      "rule.rtl-block-ltr.suggestion": "Add dir=\"rtl\" for fixed content, or dir=\"auto\" for user-generated text.",
      "rule.unisolated-token": "\u201c{token}\u201d is an LTR token inside RTL text; punctuation and line breaks can reorder it.",
      "rule.flipped-range": "The range \u201c{token}\u201d uses a neutral dash, so it follows the paragraph direction and reads right-to-left in RTL text.",
      "rule.flipped-range.suggestion": "If you want left-to-right order, wrap it in <bdi dir=\"ltr\">{token}</bdi>, or put U+2066 before it and U+2069 after it; otherwise leave it to follow the paragraph.",
      "rule.flipped-number": "\u201c{token}\u201d can display with its groups, plus signs or hyphen reversed in RTL text.",
      "rule.token.suggestion": "Wrap it in <bdi dir=\"ltr\">{token}</bdi>, or put U+2066 before it and U+2069 after it.",
      "rule.bidi-controls.unclosed": "Unclosed {control}: the control never ends, so text after it can be reordered.",
      "rule.bidi-controls.unclosed.suggestion": "Close it with {close}.",
      "rule.bidi-controls.unmatched": "{control} without a matching opening control.",
      "rule.bidi-controls.unmatched.suggestion": "Remove it, or add the matching opener before the intended span.",
      "rule.hidden-control": "Hidden {control} control in source code can reorder how this line is displayed.",
      "rule.hidden-control.suggestion": "Remove the control unless it is genuinely required.",
      "rule.bidi-override": "A {control} override can visually reorder text without changing the characters.",
      "rule.bidi-override.suggestion": "Remove the override unless it is required. Use <bdi> or dir=\"rtl\" / dir=\"ltr\" instead.",
      "rule.invalid-dir.empty": "The dir attribute has no value.",
      "rule.invalid-dir.value": "dir=\"{value}\" is not a valid direction.",
      "rule.invalid-dir.suggestion": "Use dir=\"ltr\", dir=\"rtl\", or dir=\"auto\".",
      "rule.physical-css.property": "`{prop}` is pinned to a physical side. In an RTL scope, `{logical}` follows the reading direction.",
      "rule.physical-css.property.suggestion": "Use `{logical}`.",
      "rule.physical-css.value": "`{prop}: {value}` is pinned to a physical side. In an RTL scope, use the logical side.",
      "rule.physical-css.value.suggestion": "Use `{prop}: {logical}`.",
      "rule.rtl-text-align": "This right-to-left block is explicitly left-aligned, so its text starts on the wrong side.",
      "rule.rtl-text-align.suggestion": "Use `text-align: start`, or remove the override so it follows the direction.",

      "fix.wrap-bdi": "wrap {token} in <bdi dir=\"ltr\">",
      "fix.isolate-attr": "isolate {token} with U+2066/U+2069",
      "fix.close-control": "close {control} at the end of the text",
      "fix.remove-control": "remove stray {control}",
      "fix.add-dir": "add dir=\"rtl\" to <{tag}>",
      "fix.remove-empty-dir": "remove the empty dir attribute",
      "fix.remove-invalid-dir": "remove invalid dir=\"{value}\"",
      "fix.css-replace": "replace `{from}` with `{to}`"
    },

    ar: {
      "scan": "افحص الصفحة",
      "scanning": "جارٍ الفحص\u2026",
      "checkingTab": "جارٍ فحص هذا التبويب\u2026",
      "thisTab": "هذا التبويب",
      "emptyInitial": "افتح صفحة ثم اضغط \u00abافحص الصفحة\u00bb. تظهر الملاحظات مميزة داخل الصفحة.",
      "clean": "لا توجد مشاكل اتجاه نص في هذه الصفحة.",
      "scanFailed": "فشل الفحص.",
      "copy": "نسخ JSON",
      "copied": "تم النسخ",
      "fixButton": "إصلاح الكل",
      "fixWarningsButton": "إصلاح التحذيرات",
      "fixErrorsButton": "إصلاح الأخطاء",
      "fixOne": "إصلاح",
      "fixOneLabel": "إصلاح هذه الملاحظة",
      "exportSettings": "تصدير الإعدادات",
      "importSettings": "استيراد الإعدادات",
      "settingsExported": "تم تصدير الإعدادات.",
      "settingsImported": "تم استيراد الإعدادات.",
      "settingsImportSkipped": "تم استيراد الإعدادات؛ تم تخطي {n} موقع (بلا إذن وصول).",
      "settingsImportFailed": "تعذّر استيراد الإعدادات.",
      "settingsInvalid": "ليس ملف إعدادات Bidi Lens.",
      "fixing": "جارٍ الإصلاح\u2026",
      "fixDone": "الإصلاحات المطبقة: {n}.",
      "fixRemaining": "المتبقي للمراجعة اليدوية: {n}.",
      "fixCompare": "استخدم «قبل / بعد» للمقارنة؛ أعد تحميل الصفحة لإلغاء الإصلاحات.",
      "fixViewBefore": "تعرض الصفحة قبل الإصلاح. بدّل إلى «بعد» لرؤية النتيجة.",
      "fixViewFailed": "تعذّر تبديل عرض الصفحة.",
      "fixNone": "لا توجد إصلاحات تلقائية متاحة لهذه الملاحظات.",
      "fixFailed": "تعذّر تطبيق الإصلاحات على هذه الصفحة.",
      "before": "قبل",
      "after": "بعد",
      "compareLabel": "مقارنة الصفحة قبل الإصلاح وبعده",
      "siteLabel": "هذا الموقع",
      "siteModeLabel": "وضع الموقع",
      "modeOff": "إيقاف",
      "modeAuto": "إصلاح تلقائي",
      "modeRtl": "فرض RTL",
      "autoDefaultLabel": "إصلاح تلقائي افتراضياً",
      "autoDefaultTitle": "إصلاح المواقع الجديدة تلقائياً. يتطلب الوصول إلى جميع المواقع.",
      "autoOnHint": "الإصلاح التلقائي مفعّل لهذا الموقع. يُصلَح المحتوى الجديد فور ظهوره.",
      "autoOffHint": "وضع الموقع متوقف. أعد تحميل الصفحة لاستعادة النسخة الأصلية.",
      "rtlOnHint": "فرض RTL مفعّل لهذا الموقع. أعد تحميل الصفحة لاستعادة النسخة الأصلية.",
      "autoDefaultOnHint": "الإصلاح التلقائي الافتراضي مفعّل. تُصلَح المواقع الجديدة تلقائياً.",
      "autoDefaultOffHint": "الإصلاح التلقائي الافتراضي متوقف. أعد تحميل الصفحات المفتوحة لاستعادتها.",
      "autoDenied": "لم يُمنح الإذن للموقع، لذا لم يتغيّر الإعداد.",
      "autoFailed": "تعذّر تغيير إعداد الموقع.",
      "hintInitial": "لا تغادر أي بيانات المتصفح.",
      "hintFindings": "تم تمييز المواضع في الصفحة. اضغط على أي ملاحظة للانتقال إليها.",
      "clickToScroll": "اضغط للانتقال إلى الموضع",
      "fixPrefix": "الإصلاح: ",
      "sev.error": "خطأ",
      "sev.warning": "تحذير",
      "langSwitch": "تغيير اللغة",
      "helpLabel": "مساعدة",
      "helpTooltip": "افتح دليل استخدام Bidi Lens والتوثيق.",
      "err.offLimits": "لا يمكن للإضافات فحص هذه الصفحة. جرّب صفحة http(s) عادية.",
      "err.noTab": "لا يوجد تبويب نشط لفحصه.",
      "err.clipboard": "الحافظة محجوبة. انسخ نص النافذة يدوياً.",

      "cli.fixLabel": "الإصلاح: ",
      "cli.atLabel": "الموضع: ",
      "cli.headingFixesApplied": "الإصلاحات المطبقة: {n}",
      "cli.headingFixesAvailable": "الإصلاحات المتاحة: {n}",
      "cli.headingFindings": "الملاحظات: {n}",
      "cli.clean": "لا توجد مشاكل اتجاه نص في {files}.",
      "cli.cleanFixed": "الإصلاحات المطبقة: {n}. ",
      "cli.cleanAvailable": "الإصلاحات المتاحة: {n}. ",
      "cli.scanned": "تم فحص {n}",
      "cli.inFiles": "في {files}",
      "cli.extraFixed": "، الإصلاحات المطبقة: {n}",
      "cli.extraAvailable": "، الإصلاحات المتاحة: {n}",
      "vscode.fixAll": "إصلاح كل المشكلات الآمنة في هذا الملف",
      "vscode.fixed": "Bidi Lens: عدد الإصلاحات المطبقة: {n}.",
      "vscode.noFixes": "Bidi Lens: لا توجد إصلاحات آمنة قابلة للتطبيق.",
      "vscode.configError": "Bidi Lens: تم تجاهل {file}: {message}",
      "vscode.workspaceScanned": "Bidi Lens: عدد الملفات المفحوصة: {files}، والملاحظات: {findings}.",
      "vscode.statusClean": "Bidi Lens: سليم",
      "vscode.statusCount": "Bidi Lens: عدد الملاحظات {n}",
      "vscode.statusTooltip": "ملاحظات Bidi Lens في هذا الملف. اضغط لفتح لوحة المشكلات.",
      "vscode.helpLabel": "$(book) الدليل",
      "vscode.helpTooltip": "افتح توثيق Bidi Lens ودليل الاستخدام.",

      "rule.page-direction": "لغة الصفحة هي \u00ab{lang}\u00bb، لكن {detail} لذلك تُعرض الصفحة من اليسار إلى اليمين.",
      "rule.page-direction.dirMissing": "سمة dir غير موجودة على <html>.",
      "rule.page-direction.dirLtr": "سمة dir=\"ltr\" موضوعة على <html>.",
      "rule.page-direction.suggestion": "أضف dir=\"rtl\" إلى <html>.",
      "rule.rtl-block-ltr": "هذه الكتلة معظم نصها من اليمين إلى اليسار لكنها ترث اتجاهاً من اليسار إلى اليمين.",
      "rule.rtl-block-ltr.suggestion": "أضف dir=\"rtl\" للمحتوى الثابت، أو dir=\"auto\" للنص الذي يكتبه المستخدمون.",
      "rule.unisolated-token": "\u00ab{token}\u00bb رمز باتجاه من اليسار إلى اليمين داخل نص من اليمين إلى اليسار؛ قد تعيد علامات الترقيم وفواصل الأسطر ترتيبه.",
      "rule.flipped-range": "النطاق «{token}» يستخدم شرطة محايدة الاتجاه، لذا يتبع اتجاه الفقرة؛ في النص من اليمين إلى اليسار يُقرأ من اليمين إلى اليسار (البداية على اليمين).",
      "rule.flipped-range.suggestion": "إن أردت ترتيبه من اليسار إلى اليمين فضع حوله <bdi dir=\"ltr\">{token}</bdi>، أو ضع U+2066 قبله وU+2069 بعده؛ وإلا فاتركه ليتبع اتجاه الفقرة.",
      "rule.flipped-number": "\u00ab{token}\u00bb قد تظهر مجموعاته أو إشارات + أو الشرطة فيه معكوسة داخل النص من اليمين إلى اليسار.",
      "rule.token.suggestion": "ضع حوله <bdi dir=\"ltr\">{token}</bdi>، أو ضع U+2066 قبله وU+2069 بعده.",
      "rule.bidi-controls.unclosed": "محرف التحكم {control} غير مغلق: لا ينتهي، لذا قد يُعاد ترتيب النص بعده.",
      "rule.bidi-controls.unclosed.suggestion": "أغلقه بـ {close}.",
      "rule.bidi-controls.unmatched": "محرف الإغلاق {control} بلا محرف فتح مطابق.",
      "rule.bidi-controls.unmatched.suggestion": "احذفه، أو أضف محرف الفتح المطابق قبل النص المقصود.",
      "rule.hidden-control": "محرف التحكم {control} مخفي في الكود المصدري وقد يعيد ترتيب طريقة عرض هذا السطر.",
      "rule.hidden-control.suggestion": "أزل محرف التحكم ما لم يكن له سبب حقيقي.",
      "rule.bidi-override": "محرف التجاوز {control} قد يعيد ترتيب النص بصرياً دون تغيير الحروف.",
      "rule.bidi-override.suggestion": "أزل محرف التجاوز ما لم يكن ضرورياً. استخدم <bdi> أو dir=\"rtl\" / dir=\"ltr\" بدلاً منه.",
      "rule.invalid-dir.empty": "سمة dir بلا قيمة.",
      "rule.invalid-dir.value": "القيمة dir=\"{value}\" ليست اتجاهاً صالحاً.",
      "rule.invalid-dir.suggestion": "استخدم dir=\"ltr\" أو dir=\"rtl\" أو dir=\"auto\".",
      "rule.physical-css.property": "الخاصية `{prop}` مثبتة على جهة فيزيائية. في نطاق RTL، `{logical}` يتبع اتجاه القراءة.",
      "rule.physical-css.property.suggestion": "استخدم `{logical}`.",
      "rule.physical-css.value": "القيمة `{prop}: {value}` مثبتة على جهة فيزيائية. في نطاق RTL استخدم الجهة المنطقية.",
      "rule.physical-css.value.suggestion": "استخدم `{prop}: {logical}`.",
      "rule.rtl-text-align": "هذه الكتلة ذات الاتجاه من اليمين إلى اليسار محاذاة صراحةً إلى اليسار، لذا يبدأ نصها من الجهة الخاطئة.",
      "rule.rtl-text-align.suggestion": "استخدم `text-align: start`، أو أزل التخصيص ليتبع الاتجاه.",

      "fix.wrap-bdi": "تغليف {token} بـ <bdi dir=\"ltr\">",
      "fix.isolate-attr": "عزل {token} بـ U+2066/U+2069",
      "fix.close-control": "إغلاق {control} في نهاية النص",
      "fix.remove-control": "إزالة {control} الزائد",
      "fix.add-dir": "إضافة dir=\"rtl\" إلى <{tag}>",
      "fix.remove-empty-dir": "إزالة سمة dir الفارغة",
      "fix.remove-invalid-dir": "إزالة dir=\"{value}\" غير الصالحة",
      "fix.css-replace": "استبدال `{from}` بـ `{to}`"
    }
  };

  var COUNTS = {
    en: {
      error: { one: "{n} error", other: "{n} errors" },
      warning: { one: "{n} warning", other: "{n} warnings" },
      file: { one: "{n} file", other: "{n} files" },
      finding: { one: "{n} finding", other: "{n} findings" },
      fix: { one: "{n} fix", other: "{n} fixes" },
      issue: { one: "{n} issue", other: "{n} issues" }
    },
    ar: {
      error: { zero: "لا أخطاء", one: "خطأ واحد", two: "خطآن", few: "{n} أخطاء", many: "{n} خطأً" },
      warning: { zero: "لا تحذيرات", one: "تحذير واحد", two: "تحذيران", few: "{n} تحذيرات", many: "{n} تحذيراً" },
      file: { zero: "لا ملفات", one: "ملف واحد", two: "ملفان", few: "{n} ملفات", many: "{n} ملفاً" },
      finding: { zero: "لا ملاحظات", one: "ملاحظة واحدة", two: "ملاحظتان", few: "{n} ملاحظات", many: "{n} ملاحظةً" },
      fix: { zero: "لا إصلاحات", one: "إصلاح واحد", two: "إصلاحان", few: "{n} إصلاحات", many: "{n} إصلاحاً" },
      issue: { zero: "لا مشكلات", one: "مشكلة واحدة", two: "مشكلتان", few: "{n} مشكلات", many: "{n} مشكلةً" }
    }
  };

  function normalizeLocale(locale) {
    return locale === "ar" ? "ar" : "en";
  }

  function t(locale, key, params) {
    var lang = normalizeLocale(locale);
    var table = STRINGS[lang] || STRINGS.en;
    var template = table[key];
    if (template == null) template = STRINGS.en[key];
    if (template == null) return key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, function (match, name) {
      return params[name] != null ? String(params[name]) : match;
    });
  }

  // English: one/other. Arabic: zero, one, two, few (3-10 mod 100), many.
  function count(locale, kind, n) {
    var lang = normalizeLocale(locale);
    var forms = (COUNTS[lang] || COUNTS.en)[kind] || COUNTS.en[kind];
    if (!forms) return String(n);
    if (lang === "ar") {
      if (n === 0) return forms.zero;
      if (n === 1) return forms.one;
      if (n === 2) return forms.two;
      var mod = n % 100;
      if (mod >= 3 && mod <= 10) return forms.few.replace("{n}", n);
      return forms.many.replace("{n}", n);
    }
    return (n === 1 ? forms.one : forms.other || forms.few).replace("{n}", n);
  }

  function closeName(control) {
    return control === "LRE" || control === "RLE" || control === "LRO" || control === "RLO"
      ? "PDF (U+202C)"
      : "PDI (U+2069)";
  }

  // Re-renders a finding in the requested locale. English returns the
  // engine's own strings unchanged; other locales need the structured fields
  // (token, control, controlKind, lang, dirDetail, dirValue, cssProp, ...).
  function finding(f, locale) {
    var lang = normalizeLocale(locale);
    if (lang === "en" || !f) return { message: f.message, suggestion: f.suggestion };

    var token = f.token || "";
    var control = f.control || "";
    var prop = f.cssProp || "";
    var value = f.cssValue || "";
    var logical = f.cssLogical || "";

    switch (f.rule) {
      case "page-direction":
        return {
          message: t(lang, "rule.page-direction", {
            lang: f.lang || "",
            detail: t(lang, f.dirDetail === "ltr"
              ? "rule.page-direction.dirLtr"
              : "rule.page-direction.dirMissing")
          }),
          suggestion: t(lang, "rule.page-direction.suggestion")
        };
      case "rtl-block-ltr":
        return {
          message: t(lang, "rule.rtl-block-ltr"),
          suggestion: t(lang, "rule.rtl-block-ltr.suggestion")
        };
      case "flipped-range":
        return {
          message: t(lang, "rule.flipped-range", { token: token }),
          suggestion: t(lang, "rule.flipped-range.suggestion", { token: token })
        };
      case "unisolated-token":
      case "flipped-number":
        return {
          message: t(lang, "rule." + f.rule, { token: token }),
          suggestion: t(lang, "rule.token.suggestion", { token: token })
        };
      case "bidi-controls":
        if (f.controlKind === "hidden") {
          return {
            message: t(lang, "rule.hidden-control", { control: control }),
            suggestion: t(lang, "rule.hidden-control.suggestion")
          };
        }
        if (f.controlKind === "unmatched-close") {
          return {
            message: t(lang, "rule.bidi-controls.unmatched", { control: control }),
            suggestion: t(lang, "rule.bidi-controls.unmatched.suggestion")
          };
        }
        return {
          message: t(lang, "rule.bidi-controls.unclosed", { control: control }),
          suggestion: t(lang, "rule.bidi-controls.unclosed.suggestion", { close: closeName(control) })
        };
      case "bidi-override":
        return {
          message: t(lang, "rule.bidi-override", { control: control }),
          suggestion: t(lang, "rule.bidi-override.suggestion")
        };
      case "invalid-dir":
        return {
          message: f.dirValue == null
            ? t(lang, "rule.invalid-dir.empty")
            : t(lang, "rule.invalid-dir.value", { value: f.dirValue }),
          suggestion: t(lang, "rule.invalid-dir.suggestion")
        };
      case "physical-css":
        if (value) {
          return {
            message: t(lang, "rule.physical-css.value", { prop: prop, value: value }),
            suggestion: t(lang, "rule.physical-css.value.suggestion", { prop: prop, logical: logical })
          };
        }
        return {
          message: t(lang, "rule.physical-css.property", { prop: prop, logical: logical }),
          suggestion: t(lang, "rule.physical-css.property.suggestion", { logical: logical })
        };
      case "rtl-text-align":
        return {
          message: t(lang, "rule.rtl-text-align"),
          suggestion: t(lang, "rule.rtl-text-align.suggestion")
        };
      default:
        return { message: f.message, suggestion: f.suggestion };
    }
  }

  function fix(fixInfo, locale) {
    var lang = normalizeLocale(locale);
    if (lang === "en" || !fixInfo) return fixInfo.description;
    if (!fixInfo.i18n) return fixInfo.description;
    return t(lang, "fix." + fixInfo.i18n.key, fixInfo.i18n.params);
  }

  NS.i18n = {
    locales: ["en", "ar"],
    normalize: normalizeLocale,
    isRTL: function (locale) { return normalizeLocale(locale) === "ar"; },
    t: t,
    count: count,
    finding: finding,
    fix: fix
  };
})(globalThis);
