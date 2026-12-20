# Security Policy

Bidi Lens handles untrusted page content in a browser extension and untrusted
source files in its CLI and editor integrations. Reports about bidi-based
visual spoofing (Trojan Source), unsafe autofixes, permission issues, or
dependency/runtime problems are welcome.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.2.x | yes |
| 0.1.x | security fixes only |

## Reporting a vulnerability

Please do not open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting on the repository (Security → Report a vulnerability),
or email **hani12122001@gmail.com** with:

- affected component (CLI, browser extension, VS Code extension, website),
- reproduction steps or a minimal sample file,
- impact and any suggested fix.

You should receive an acknowledgement within a few days. Please give a
reasonable window for a fix before public disclosure.

## Scope notes

- The CLI, browser extension and VS Code extension make **no network
  requests** and collect no telemetry.
- The browser extension's autofix only wraps tokens, adds `dir="rtl"`, closes
  or removes bidi controls, and rewrites physical CSS in RTL scopes. It never
  auto-changes RLO/LRO overrides, an explicit `dir="ltr"` on `<html>`, or
  neutral-dash ranges.
- `--trojan-source` is an opt-in raw scanner for hidden bidi controls in any
  source file; it reports only and never edits.
