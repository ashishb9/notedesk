# NoteDesk

Free online tools and step by step troubleshooters, live at [notedeskapp.com](https://notedeskapp.com).

NoteDesk is a static website with 147 tools, 114 troubleshooters and 39 notes. There is no visitor sign up and no build step. Most tools run entirely in the browser, so files and text are processed on the visitor's device. The few lookups that leave the browser, such as DNS, WHOIS and public IP checks, are explained on the tool page and in [privacy.html](https://notedeskapp.com/privacy.html).

## Categories

| Category | What it covers |
| --- | --- |
| [PDF and Documents](https://notedeskapp.com/categories/pdf-documents.html) | Merge, split, compress and convert PDF files |
| [Image and Photo](https://notedeskapp.com/categories/image-photo.html) | Compress, resize, crop, passport photo, HEIC and OCR |
| [Text and Writing](https://notedeskapp.com/categories/text-writing.html) | Clean, sort, compare and convert text |
| [Developer and Data](https://notedeskapp.com/categories/developer-data.html) | JSON, CSV, regex, cron and site files |
| [Network and IT](https://notedeskapp.com/categories/network-it.html) | Subnet, DNS, WHOIS, IP and email header tools |
| [Windows and Hardware Tests](https://notedeskapp.com/categories/windows-hardware.html) | Keyboard, mouse, webcam, microphone and screen tests |
| [Security and Privacy](https://notedeskapp.com/categories/security-privacy.html) | Passwords, hashes, JWT and encryption |
| [Money and Calculators](https://notedeskapp.com/categories/money-calculators.html) | Income tax, SIP, EMI, GST and salary calculators for India |
| [Date, Time and Everyday](https://notedeskapp.com/categories/date-time-everyday.html) | Age, BMI, working days and world clock |
| [Generators and QR](https://notedeskapp.com/categories/generators-qr.html) | QR codes, UPI QR, barcodes and WhatsApp links |

## Top tools

- [Word to PDF Converter](https://notedeskapp.com/tools/word-to-pdf.html) and [PDF to Word Converter](https://notedeskapp.com/tools/pdf-to-word.html)
- [Merge PDF Files](https://notedeskapp.com/tools/pdf-merge.html), [Compress PDF](https://notedeskapp.com/tools/pdf-compress.html) and [JPG to PDF](https://notedeskapp.com/tools/jpg-to-pdf.html)
- [Image Compressor](https://notedeskapp.com/tools/image-compressor.html) and [Indian Passport Photo Maker](https://notedeskapp.com/tools/passport-photo-maker.html)
- [Income Tax Calculator India](https://notedeskapp.com/tools/income-tax-calculator.html), [SIP Calculator](https://notedeskapp.com/tools/sip-calculator.html) and [EMI Calculator](https://notedeskapp.com/tools/emi-calculator.html)
- [UPI QR Code Generator](https://notedeskapp.com/tools/upi-qr-generator.html) and [QR Code Generator](https://notedeskapp.com/tools/qr-code-generator.html)
- [Password Generator](https://notedeskapp.com/tools/password-generator.html), [JSON Formatter](https://notedeskapp.com/tools/json-formatter.html) and [Subnet Calculator](https://notedeskapp.com/tools/subnet-calculator.html)
- [What Is My IP Address](https://notedeskapp.com/tools/what-is-my-ip.html), [WHOIS Lookup](https://notedeskapp.com/tools/whois-domain-lookup.html) and [DNS Record Checker](https://notedeskapp.com/tools/dns-lookup.html)

## Troubleshooters and notes

The [troubleshooters](https://notedeskapp.com/troubleshoot.html) cover common Windows, Outlook, printer, Wi-Fi and VPN problems with fixes in a safe order and clear escalation points. The [notes](https://notedeskapp.com/notes.html) are background references on Windows, Linux, web development and support work.

## How it is built

Plain HTML, CSS and JavaScript, served as static files. Tool code is split into versioned JavaScript files by batch, heavy libraries such as PDF and OCR code load only when a tool needs them, and a service worker provides offline fallback for core pages. Every page carries a content security policy, and library code loaded from a CDN is pinned with integrity hashes.

To run it locally, serve the folder with any static file server, for example:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Contact and licence

Questions or corrections: [notedesk.tech@gmail.com](mailto:notedesk.tech@gmail.com). Security reports: see [SECURITY.md](SECURITY.md).

Licensed under the [MIT License](LICENSE).
