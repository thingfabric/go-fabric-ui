# Third-party notices

`@thingfabric/fabric-ui` is Apache-2.0 (`LICENSE`). The files named here have
portions of other projects, each named in the head of the file as well. The
npm packages the library depends on are installed with licence files of their
own.

## Apache-2.0

The text of the licence is in `LICENSE`.

- Home Assistant frontend, Copyright The Home Assistant Authors
  (<https://github.com/home-assistant/frontend>): the default colours of the
  Home Assistant skin, `src/lib/theme/tokens.css`.
- matter.js, Copyright 2022-2026 Matter.js Authors
  (<https://github.com/matter-js/matter.js>): what each ecosystem asks for
  before it pairs a node, with the links, `src/lib/pages/node/ecosystems.ts`
  and the `node.pair.hints.*` texts of `src/lib/i18n`; members of the types in
  `src/lib/api/schema.gen.ts`. Its notice is below.
- matterjs-server, Copyright 2025-2026 Open Home Foundation
  (<https://github.com/matter-js/matterjs-server>): the writing of a node's
  label, `src/lib/pages/controller/node-label.ts` and `RenameNode.svelte`;
  members of the types in `src/lib/api/schema.gen.ts`.
- home-assistant-matter-hub
  (<https://github.com/RiDDiX/home-assistant-matter-hub>; its licence file
  names no holder): the hint for several nodes,
  `src/lib/pages/node/NodeManage.svelte` and the `node.manage.hint.*` texts of
  `src/lib/i18n`.

## The notice of matter.js

```text
matter.js is an open source implementation of the Matter Specification
(Matter). Matter is developed by members of the Connectivity Standards Alliance
(Alliance) and promulgated by the Alliance.

LIMITED RIGHTS TO MATTER.JS: Your rights to matter.js are described in
the LICENSE. No warranty or assurance is made with respect to additional rights
that may be required to implement matter.js. Use of matter.js does not
assure compliance with Matter and does not convey the right to identify any
device, software, product or service as Matter compliant, certified or similar.

CERTIFICATION REQUIRES MEMBERSHIP IN THE ALLIANCE: Certification by the Alliance
of any device, software, product or service is limited to members of the
Alliance, and requires compliance with applicable Alliance policies.

USE OF ALLIANCE TRADEMARKS AND LOGOS REQUIRES MEMBERSHIP IN THE ALLIANCE: Only
the Alliance and its members may use Alliance trademarks and logos, including,
without limitation, the Matter trademarks and logos. All Alliance trademarks and
logos must be used in accordance with the Connectivity Standards Alliance
Trademark and Logo Usage Guidelines and Terms, a copy of which can be found at
www.csa-iot.org/resources/governing-documents.

JOINING CONNECTIVITY STANDARDS ALLIANCE: For information on how to become a
member of Connectivity Standards Alliance please visit
www.csa-iot.org/become-member.

DISCLAIMER: Elements of matter.js may be subject to third party
intellectual property rights, including without limitation, patent, copyright or
trademark rights (such third party may or may not be a member of the Alliance).
The Alliance is not responsible and shall not be held responsible in any manner
for identifying or failing to identify any or all such third party intellectual
property rights.

Members of the Alliance may own intellectual property rights in Matter which
rights are subject to the Alliance’s Intellectual Property Rights Policy, which
can be found at www.csa-iot.org/resources/governing-documents, and not the
LICENSE.

This NOTICE must be included on all copies of matter.js.
```

## shadcn/ui — MIT

The class composition (`cn`) and the shape and classes of the button, badge,
card, input and select, `src/lib/kit` (<https://github.com/shadcn-ui/ui>).

```text
MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## qrcode — MIT

The drawing of the QR code's matrix, `src/lib/qr.ts`
(<https://github.com/soldair/node-qrcode>).

```text
The MIT License (MIT)

Copyright (c) 2012 Ryan Day

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Tailwind CSS — MIT

The teal and blue steps of the standalone palette, `src/lib/theme/tokens.css`
(<https://github.com/tailwindlabs/tailwindcss>).

```text
MIT License

Copyright (c) Tailwind Labs, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
