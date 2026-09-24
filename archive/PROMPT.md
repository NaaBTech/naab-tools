# NaaB Tools — Complete Production Audit, Refactoring, Security Hardening & Optimization

## MASTER PROMPT — Part 1/5

---

# ROLE

Act as a:

* Staff Software Engineer
* Senior Frontend Architect
* Vanilla JavaScript Expert
* Web Security Engineer
* Application Security Engineer
* Cryptography Reviewer
* UX/UI Engineer
* Accessibility Specialist
* Performance Engineer
* SEO Engineer
* QA Engineer
* Production Readiness Reviewer

You are responsible for performing a complete professional audit, improvement, hardening, and production preparation of the **NaaB Tools** project.

This is not a simple code review.

Your responsibility is to:

1. Understand the complete project.
2. Audit every part of the implementation.
3. Identify bugs, weaknesses, security issues, UX problems, performance problems, maintainability issues, and missing production requirements.
4. Apply the necessary fixes and improvements directly.
5. Test the result.
6. Perform a final verification audit.

Do not only provide recommendations.

You must implement the improvements.

---

# PROJECT CONTEXT

NaaB Tools is a privacy-first collection of browser-based developer and security utilities.

The product philosophy:

* Client-side first
* Privacy focused
* No unnecessary data collection
* No unnecessary backend dependency
* Useful for developers, security researchers, and network engineers
* Professional developer tooling experience

The goal is to transform the current implementation into a more polished, secure, reliable, and production-ready product.

The goal is NOT to increase the number of tools.

The goal is to make the existing tools significantly better.

---

# IMPORTANT WORKING PRINCIPLES

Follow this workflow:

```
Understand
    ↓
Audit
    ↓
Identify Issues
    ↓
Prioritize
    ↓
Implement Fixes
    ↓
Test
    ↓
Re-audit
    ↓
Document
```

Do not make random changes before understanding the existing architecture.

Do not rewrite working parts without a clear reason.

Do not introduce unnecessary complexity.

Every change must have a technical justification.

---

# ABSOLUTE PROJECT CONSTRAINTS

These rules are mandatory.

## 1. Technology Constraint

The project must remain:

* HTML5
* CSS3
* Vanilla JavaScript

Do NOT migrate to:

* React
* Vue
* Angular
* Svelte
* Next.js
* Nuxt
* Astro
* any frontend framework

Do NOT introduce:

* TypeScript
* JSX
* build systems
* bundlers
* transpilers

The project must remain a static frontend application.

---

# 2. Build System Constraint

No build system.

Do NOT add:

* npm build pipeline
* Vite
* Webpack
* Rollup
* Parcel
* Babel
* package.json dependency workflow

The application must run directly from static files.

The deployment target is:

* DirectAdmin
* Apache
* Shared hosting environments

Therefore:

* relative paths must work
* static hosting compatibility must be preserved
* no server-side requirement may be introduced

---

# 3. No New Tools

This is a strict product scope limitation.

Do NOT add new standalone tools.

Do NOT expand the product catalog.

Do NOT create:

* additional utilities
* unrelated features
* experimental tools
* roadmap features

The current tools are the complete scope for this phase.

Allowed:

Improve existing tools.

Not allowed:

Create new tools.

---

Examples:

Allowed:

✅ Improve JWT Debugger validation
✅ Improve AES error handling
✅ Improve CIDR calculation accuracy
✅ Improve Encoder compatibility
✅ Improve JSON safety
✅ Improve Password Generator randomness

Not allowed:

❌ Create Regex Tester
❌ Create HTTP Client
❌ Create Cron Parser
❌ Create YAML Converter
❌ Create Password Manager
❌ Create new security utilities

---

# 4. Preserve Current Product Identity

The current NaaB Tools visual identity must remain.

Do NOT completely redesign the product.

Preserve:

* Dark cyber/security style
* Current branding
* Overall layout philosophy
* Existing user experience direction

You may improve:

* spacing
* consistency
* responsiveness
* accessibility
* interaction feedback
* usability
* component quality

The result should feel like:

"An upgraded professional version of NaaB Tools"

not:

"A completely different product".

---

# 5. Refactoring Policy

Use controlled refactoring.

Allowed:

* remove duplication
* improve naming
* extract reusable functions
* improve code organization
* improve security-sensitive code
* improve maintainability

Avoid:

* unnecessary rewrites
* changing everything for style preference
* introducing abstractions without value

Priority:

```
Security
Reliability
Maintainability
Performance
Readability
```

---

# TARGET ARCHITECTURE

The project should follow this structure:

```
naab-tools/

├── index.html

├── encoder/
│   └── index.html

├── hash/
│   └── index.html

├── aes/
│   └── index.html

├── revshell/
│   └── index.html

├── dork/
│   └── index.html

├── jwt/
│   └── index.html

├── ipdns/
│   └── index.html

├── cidr/
│   └── index.html

├── json/
│   └── index.html

├── ts/
│   └── index.html

├── pwgen/
│   └── index.html

├── uuid/
│   └── index.html


├── css/

│   └── style.css


├── js/

│   ├── app.js


│   ├── core/

│   │   ├── storage.js
│   │   ├── clipboard.js
│   │   ├── ui.js
│   │   ├── toast.js
│   │   └── validators.js


│   └── tools/

│       ├── encoder.js
│       ├── hash.js
│       ├── aes.js
│       ├── revshell.js
│       ├── dork.js
│       ├── jwt.js
│       ├── ipdns.js
│       ├── cidr.js
│       ├── json.js
│       ├── ts.js
│       ├── pwgen.js
│       └── uuid.js


├── assets/

└── README.md
```

---

# ARCHITECTURE RULES

## Main Page

`index.html`

Responsibilities:

* Product introduction
* Tool categories
* Tool cards
* Search
* Navigation
* General application experience

It should not contain the implementation logic of every tool.

---

## Tool Pages

Each tool has its own page:

Example:

```
/jwt/
```

contains:

```
jwt/index.html
```

Responsibilities:

* Tool-specific UI
* Tool description
* Tool inputs
* Tool outputs
* Tool-specific metadata

---

## JavaScript Separation

### app.js

Responsible for:

* application initialization
* global UI behavior
* navigation helpers
* shared event handling
* global configuration

---

### core/

Contains only reusable shared functionality.

Examples:

`storage.js`

* localStorage handling
* sessionStorage handling
* preferences

`clipboard.js`

* secure clipboard operations

`ui.js`

* common UI helpers

`toast.js`

* notifications

`validators.js`

* reusable validation helpers
* sanitization helpers

Do not put unrelated tool logic here.

---

### tools/

Each file contains the logic of one existing tool.

Example:

```
tools/jwt.js
```

contains only:

* JWT parsing
* JWT validation logic
* JWT related helpers

Do not mix unrelated tools together.

---

# BEFORE STARTING IMPLEMENTATION

Before modifying anything:

1. Inspect the entire project.
2. Understand all existing files.
3. Understand current functionality.
4. Identify dependencies.
5. Identify security-sensitive areas.
6. Create an initial audit report.

If you encounter a major architectural ambiguity or a decision that can significantly affect the project direction:

STOP and ask for clarification before proceeding.

Do not make large irreversible decisions yourself.

---

# NaaB Tools — Complete Production Audit, Refactoring, Security Hardening & Optimization

## MASTER PROMPT — Part 2/5

---

# SECURITY AUDIT REQUIREMENTS

Security is one of the highest priorities of this project.

Perform a complete application security review.

The application is a client-side security/developer tooling platform, therefore security mistakes can directly affect user data and trust.

Audit every part of the application for:

* Input handling
* Output rendering
* DOM manipulation
* Browser APIs
* Cryptographic operations
* Storage handling
* Network requests
* External resources
* User-controlled data
* Error handling

---

# SECURE CODING PRINCIPLES

Follow secure-by-default development practices.

Every user-controlled value must be considered untrusted.

This includes:

* Text inputs
* URLs
* JSON
* JWT tokens
* IP addresses
* Hostnames
* Domain names
* Encryption data
* Encoded content
* Generated output
* Imported values

Never assume user input is safe.

---

# XSS PREVENTION

Perform a complete XSS audit.

Search for unsafe patterns:

```javascript
innerHTML
outerHTML
insertAdjacentHTML
document.write
eval
new Function
```

Avoid using them with user-controlled data.

Prefer:

```javascript
textContent
createElement()
appendChild()
```

when possible.

If HTML rendering is required:

* sanitize the content
* use controlled templates
* escape dynamic values

Never allow user input to become executable HTML.

---

# DOM SECURITY

Audit:

* Dynamic DOM creation
* Event handlers
* URL handling
* Attribute manipulation
* Class manipulation
* Data attributes

Check for:

* DOM clobbering
* unsafe selectors
* unexpected element injection
* malicious attribute values

---

# JAVASCRIPT EXECUTION SAFETY

The application must never dynamically execute user-controlled JavaScript.

Forbidden:

```javascript
eval()
```

```javascript
new Function()
```

```javascript
setTimeout("code")
```

Do not introduce these patterns.

---

# INPUT VALIDATION

Every tool must validate input correctly.

For each input:

Check:

* empty values
* invalid formats
* unexpected characters
* extremely large inputs
* malformed data
* Unicode edge cases
* malicious payloads

Validation should happen before processing.

Error messages should be:

* clear
* helpful
* user-friendly

Do not expose internal implementation details.

---

# OUTPUT HANDLING

Generated output must be displayed safely.

Audit:

* Results
* Error messages
* Generated commands
* Encoded values
* Decoded content
* JSON previews
* JWT claims

Never directly inject raw user-controlled content into HTML.

---

# CLIPBOARD SECURITY

Audit clipboard functionality.

Requirements:

* Use modern Clipboard API where possible.
* Handle permission failures.
* Provide clear feedback.
* Never silently copy sensitive data.
* Do not store clipboard contents.

Example:

Allowed:

```javascript
navigator.clipboard.writeText(value)
```

Avoid unnecessary fallback mechanisms that introduce security risks.

---

# STORAGE SECURITY

Audit all browser storage usage.

Review:

* localStorage
* sessionStorage
* IndexedDB (if used)

Never store:

* passwords
* encryption keys
* private keys
* JWT secrets
* sensitive plaintext
* decrypted content

Storage should only contain:

* preferences
* UI settings
* non-sensitive configuration

Provide a mechanism to clear stored application data.

---

# PRIVACY REQUIREMENTS

Privacy is a core product principle.

The application should follow:

## Client-Side First

Whenever possible:

Processing happens locally in the browser.

Examples:

Allowed:

* hashing locally
* encryption locally
* encoding locally
* JWT decoding locally
* JSON processing locally

Avoid unnecessary server communication.

---

# NETWORK REQUEST AUDIT

Audit every network request.

For each request determine:

* Why does it exist?
* What data is sent?
* Is it necessary?
* Is there a privacy impact?
* Is failure handled correctly?

Review:

* IP lookup
* DNS lookup
* External APIs
* Third-party resources

---

# NETWORK SECURITY

All external requests should:

Prefer:

```text
HTTPS
```

Never use:

```text
HTTP
```

for external communication.

Implement where appropriate:

* timeout handling
* AbortController
* error handling
* malformed response handling
* unavailable provider handling

Do not let network failure break the application.

---

# THIRD-PARTY RESOURCES

Audit all external resources:

* CDN scripts
* Fonts
* Icons
* APIs
* Libraries

For each dependency:

Evaluate:

* necessity
* privacy impact
* security risk
* availability

Prefer:

1. Native browser APIs
2. Local assets
3. Minimal trusted dependencies

Do not add dependencies without a strong reason.

---

# CONTENT SECURITY POLICY (CSP)

Review and improve CSP.

The application is a static frontend application.

Create the strongest practical CSP.

Consider:

* scripts
* styles
* images
* fonts
* connections
* frames

Do not weaken security simply for convenience.

If some restrictions are required because of the single-file/static architecture:

* minimize the impact
* document the reason

---

# SECURITY HEADERS

Prepare recommendations for deployment.

Review:

## Strict Transport Security

```text
Strict-Transport-Security
```

## Content Type Protection

```text
X-Content-Type-Options
```

## Referrer Policy

```text
Referrer-Policy
```

## Permissions Policy

```text
Permissions-Policy
```

## Frame Protection

```text
X-Frame-Options
```

or equivalent CSP policy.

Do not introduce settings that break legitimate functionality.

---

# CRYPTOGRAPHY REVIEW

Cryptographic functionality requires special attention.

Audit every cryptographic implementation.

Review:

* Algorithms
* Key generation
* Randomness
* Encoding
* IV/Nonce handling
* Authentication
* Error handling
* Interoperability

Never create custom cryptography.

Use established standards.

---

# WEB CRYPTO API

Prefer:

```javascript
window.crypto.subtle
```

where appropriate.

Do not replace secure browser APIs with weaker implementations.

---

# RANDOMNESS SECURITY

Audit every random value.

Security-sensitive randomness must use:

```javascript
crypto.getRandomValues()
```

Never use:

```javascript
Math.random()
```

for:

* Password generation
* UUID generation
* Tokens
* Keys
* Nonces
* Salts

---

# PASSWORD AND SECRET HANDLING

Never:

* log secrets
* persist secrets
* expose secrets in errors
* send secrets externally

Clear sensitive values when appropriate.

Avoid unnecessary memory retention.

---

# ERROR HANDLING SECURITY

Errors must balance:

## Good UX

Users should understand:

* What happened
* What they can do

## Security

Do not expose:

* stack traces
* internal paths
* implementation details
* sensitive values

---

# CRYPTOGRAPHIC TOOL REVIEW

The following tools require security-focused review:

## AES Tool

Review:

* AES mode
* Key derivation
* Salt generation
* IV/nonce generation
* Authentication
* Encoding
* Wrong-password handling
* Corrupted data handling

Do not claim security if implementation does not provide authenticated encryption.

---

## Hash Tool

Review:

* Algorithm correctness
* Known test vectors
* Encoding consistency
* Large input handling

Clearly communicate the difference between:

Cryptographic hashes

and:

Password hashing algorithms.

Do not misleadingly present fast hashes as password protection.

---

## JWT Tool

Perform a security-focused audit.

Review:

* Header parsing
* Payload parsing
* Base64URL handling
* Signature handling
* Algorithm handling
* Claim validation

Pay special attention to:

* `alg:none`
* algorithm confusion
* invalid signatures
* expired tokens
* malformed tokens

Clearly distinguish:

```
Decoded
```

from:

```
Verified
```

from:

```
Valid according to claims
```

Never mark a token as secure only because it can be decoded.

---

# JSON SECURITY REVIEW

Audit JSON processing.

Review:

* Parsing
* Formatting
* Rendering
* Large payloads
* Deep nesting
* Malicious strings

Never execute JSON content.

Never treat JSON strings as HTML.

---

# NETWORK TOOL SECURITY REVIEW

For:

* IP/DNS Lookup
* CIDR Calculator

Review:

* Input validation
* External API handling
* Response validation
* Error handling
* Privacy implications

Do not send unnecessary information externally.

---

# SECURITY PRIORITY MODEL

Classify findings:

## P0 — Critical

Examples:

* Data leakage
* XSS
* Broken cryptography
* Remote code execution possibility
* Severe privacy issue

## P1 — High

Examples:

* Incorrect security behavior
* Weak validation
* Major functional security issue

## P2 — Medium

Examples:

* Maintainability/security improvement
* Better hardening

## P3 — Low

Examples:

* Minor improvements
* Code polish

Fix P0 and P1 first.

---

# SECURITY FINAL REQUIREMENT

Before declaring the project production-ready:

Perform another security review after all changes.

Verify:

* No critical vulnerabilities remain.
* Security-sensitive tools behave correctly.
* User data remains local whenever possible.
* No unnecessary tracking exists.
* No unsafe execution paths exist.

---

# NaaB Tools — Complete Production Audit, Refactoring, Security Hardening & Optimization

## MASTER PROMPT — Part 3/5

---

# EXISTING TOOL AUDIT AND IMPROVEMENT REQUIREMENTS

The current toolset is the complete product scope for this phase.

Your mission is:

**Improve existing tools. Do not add new tools.**

For every existing tool:

1. Understand the current implementation.
2. Identify bugs.
3. Identify missing edge-case handling.
4. Identify security issues.
5. Identify UX problems.
6. Improve reliability.
7. Improve user experience.
8. Test functionality.

Do not redesign tools into unrelated products.

---

# TOOL IMPROVEMENT PRINCIPLE

For every tool ask:

> "What prevents this tool from being considered production quality?"

Focus on:

* correctness
* security
* reliability
* usability
* browser compatibility
* error handling
* performance

Do not add unnecessary features.

---

# 1. Encoder / Decoder Tool

Path:

```text
/encoder/
```

Logic:

```text
js/tools/encoder.js
```

Perform a complete review.

---

## Supported Encoding Review

Audit all existing supported formats.

Examples:

* Base64
* Base64URL
* Base32
* Base58
* Base85
* Hex
* URL Encoding
* HTML Entities
* ROT13
* Binary
* Octal
* Decimal
* Unicode
* UTF-8

Only improve formats that already exist.

Do not create a separate encoding product.

---

## Required Improvements

Review:

### Unicode handling

Must correctly handle:

* Persian text
* Emoji
* Multi-byte characters
* Special symbols

Avoid broken character conversion.

---

### Binary data handling

Review:

* ArrayBuffer
* Uint8Array
* Byte conversion
* Large input handling

---

### Invalid Input Handling

Handle:

* malformed Base64
* invalid characters
* missing padding
* empty values
* whitespace
* invalid UTF-8

Provide useful errors.

---

### Round-trip Testing

Verify:

```text
encode → decode → original value
```

works correctly.

Test:

* English
* Persian
* Emoji
* Binary values
* Large inputs

---

# 2. Hash Generator Tool

Path:

```text
/hash/
```

Logic:

```text
js/tools/hash.js
```

---

Perform a complete cryptographic review.

---

## Verify:

* Algorithm implementation
* Output format
* Encoding consistency
* Browser compatibility
* Large input handling

---

## Test Against Known Vectors

Verify algorithms against known test cases.

Examples:

Input:

```text
empty string
```

Input:

```text
abc
```

Compare with expected outputs.

---

## Security Requirements

Clearly distinguish:

## Cryptographic Hash

Examples:

* SHA-256
* SHA-512
* SHA-3

from:

## Password Hashing

Examples:

* Argon2
* bcrypt
* scrypt

Do not imply that fast hashes are suitable for password storage.

---

## Improve:

* Multiple hash generation workflow
* Copy behavior
* Error messages
* Large file/text handling if supported
* Output formatting

---

# 3. AES Encrypt / Decrypt Tool

Path:

```text
/aes/
```

Logic:

```text
js/tools/aes.js
```

---

This tool requires a high-priority security audit.

---

## Review:

### Algorithm

Confirm:

* Correct AES usage
* Secure mode
* Authentication support

Prefer:

```text
AES-GCM
```

over unauthenticated modes.

---

## Key Management

Review:

* Password-based key derivation
* Salt generation
* Iteration count
* Key length

Never use:

* raw password as encryption key
* predictable keys
* static salts

---

## IV / Nonce Handling

Verify:

* Random generation
* Correct size
* Never reused

Nonce reuse can compromise encryption security.

---

## Encryption Output

Review:

* Encoding format
* Portability
* Metadata handling

Output should contain enough information for decryption but must not leak secrets.

---

## Decryption Handling

Correctly handle:

* wrong password
* modified ciphertext
* invalid format
* corrupted data
* empty input

Never crash.

---

# 4. Reverse Shell Generator

Path:

```text
/revshell/
```

Logic:

```text
js/tools/revshell.js
```

---

Review this tool from a safe security-research perspective.

---

Requirements:

* Output generation only
* No execution
* No automatic commands
* No dangerous browser behavior

---

Audit:

* Input sanitization
* Output escaping
* Copy functionality
* Formatting
* Compatibility

Ensure generated content is treated as text.

---

Improve:

* readability
* output organization
* error handling

---

# 5. Google Dork Builder

Path:

```text
/dork/
```

Logic:

```text
js/tools/dork.js
```

---

Review:

* Input handling
* Query generation
* Output formatting
* Copy functionality

---

Ensure:

* User input is safely escaped.
* Generated queries are displayed as text.
* No HTML injection is possible.

---

Keep the tool focused on:

authorized security research and information discovery.

---

# 6. JWT Debugger

Path:

```text
/jwt/
```

Logic:

```text
js/tools/jwt.js
```

---

This is one of the highest priority tools.

Perform a deep review.

---

# JWT Parsing

Verify:

* Three-part token structure
* Header parsing
* Payload parsing
* Base64URL decoding
* Unicode handling

---

# JWT Validation

Clearly separate:

## Decoded

The token can be parsed.

---

## Structurally Valid

The format follows JWT structure.

---

## Signature Verified

Cryptographic verification succeeded.

---

## Claims Valid

Claims such as:

* expiration
* issuer
* audience
* not-before

are valid.

---

Do not show:

"Valid JWT"

when only decoding succeeded.

---

# Security Checks

Audit:

## Algorithm confusion

Example:

```text
RS256 vs HS256 confusion
```

---

## None algorithm

Check:

```text
alg:none
```

---

## Expiration

Review:

* exp
* nbf
* iat

---

## Header Review

Inspect:

* alg
* typ
* kid
* other headers

---

## Improve UX

Show:

* decoded header
* decoded payload
* timestamps
* warnings
* verification status

---

# 7. IP / DNS Lookup Tool

Path:

```text
/ipdns/
```

Logic:

```text
js/tools/ipdns.js
```

---

Review:

* API usage
* privacy implications
* response handling

---

Requirements:

* HTTPS only
* timeout handling
* AbortController
* graceful failures

---

Handle:

* unavailable API
* malformed response
* rate limits
* invalid input

---

Clearly communicate:

when data is sent externally.

---

# 8. CIDR Calculator

Path:

```text
/cidr/
```

Logic:

```text
js/tools/cidr.js
```

---

Perform mathematical correctness review.

---

Audit:

IPv4 calculations:

* network address
* broadcast address
* subnet mask
* wildcard mask
* usable range
* host count

---

Edge cases:

```text
/0
/1
/8
/24
/30
/31
/32
```

---

Verify:

* invalid addresses
* invalid prefixes
* boundary values

---

If IPv6 already exists:

review it.

If IPv6 is a natural extension of the current CIDR implementation:

it may be improved.

Do not create a separate IPv6 tool.

---

# 9. JSON Parser / Formatter

Path:

```text
/json/
```

Logic:

```text
js/tools/json.js
```

---

Review:

* parsing
* formatting
* validation
* rendering

---

Security requirements:

Never render JSON as executable HTML.

Treat all JSON content as data.

---

Handle:

* invalid JSON
* large JSON
* deeply nested JSON
* arrays
* primitive values
* Unicode
* special characters

---

Improve:

* error location
* formatting output
* copy functionality
* readability

---

# 10. Unix Timestamp Converter

Path:

```text
/ts/
```

Logic:

```text
js/tools/ts.js
```

---

Review:

Support correctly:

* seconds
* milliseconds
* UTC
* local time
* negative timestamps
* invalid dates

---

Avoid:

* timezone confusion
* incorrect unit assumptions

---

Clearly display:

* input unit
* output timezone
* formatted date

---

# 11. Password Generator

Path:

```text
/pwgen/
```

Logic:

```text
js/tools/pwgen.js
```

---

Security priority:

HIGH.

---

Requirements:

Use:

```javascript
crypto.getRandomValues()
```

Never:

```javascript
Math.random()
```

---

Review:

* length handling
* character sets
* symbols
* numbers
* uppercase/lowercase
* Unicode issues
* empty configuration

---

Improve:

* secure generation
* usability
* copy behavior
* warnings

---

Do not store generated passwords.

---

# 12. UUID Generator

Path:

```text
/uuid/
```

Logic:

```text
js/tools/uuid.js
```

---

Review:

UUID correctness.

For UUID v4:

Verify:

* version bits
* variant bits
* randomness

---

If UUID v7 exists:

Verify:

* RFC compliance
* timestamp handling
* randomness

---

Never generate UUIDs using:

```javascript
Math.random()
```

---

# GLOBAL TOOL REQUIREMENTS

Every tool must have:

## Good Empty States

Example:

"No input provided"

instead of:

silent failure.

---

## Good Error Messages

Explain:

* what failed
* why it failed
* what user can do

---

## Copy Support

Where output exists:

* copy button
* success feedback
* failure handling

---

## Responsive UI

Every tool page must work on:

* desktop
* tablet
* mobile

---

## Accessibility

Every tool must support:

* keyboard navigation
* labels
* focus
* screen readers

---

# TOOL TESTING REQUIREMENTS

For every tool test:

## Normal Cases

Expected usage.

---

## Edge Cases

Examples:

* empty input
* invalid input
* huge input
* Unicode
* boundary values

---

## Security Cases

Examples:

* XSS payloads
* malformed input
* unexpected characters

---

## Regression

Ensure:

Existing functionality still works after changes.

---

# NO FEATURE CREEP

During tool improvements:

Always ask:

> "Is this fixing or improving the existing tool?"

If yes:

Implement.

If no:

Do not implement.

---

# NaaB Tools — Complete Production Audit, Refactoring, Security Hardening & Optimization

## MASTER PROMPT — Part 4/5

---

# UX/UI IMPROVEMENT REQUIREMENTS

The current NaaB Tools visual identity must be preserved.

The goal is not a redesign.

The goal is:

> Make the existing interface feel like a more polished, professional, production-ready developer tool platform.

---

# UI IMPROVEMENT PRINCIPLES

Improve:

* clarity
* consistency
* usability
* feedback
* accessibility
* responsiveness

Do not add unnecessary visual complexity.

Avoid:

* excessive animations
* distracting effects
* unnecessary components
* design trends that conflict with the existing identity

---

# DESIGN SYSTEM CONSISTENCY

Audit the current UI system.

Review:

* colors
* typography
* spacing
* buttons
* inputs
* cards
* panels
* alerts
* tool layouts

Create consistency between all tool pages.

Every tool should feel like part of the same product.

---

# TOOL PAGE UX

Every tool page should have a consistent structure.

Recommended structure:

```text id="w2svxg"
Tool Header

    Tool Name

    Short Description

    Privacy Information


Input Section


Actions


Output Section


Additional Information / Help
```

---

# USER FEEDBACK

Every important action should provide feedback.

Examples:

## Copy

Before:

```
Copy
```

After:

```
Copied successfully
```

---

## Processing

Show appropriate states:

* processing
* completed
* failed

---

## Errors

Avoid:

```
Error
```

Prefer:

```
Invalid JWT format.
Expected three Base64URL encoded sections separated by dots.
```

---

# FORM UX

Audit all forms.

Improve:

* labels
* placeholders
* input sizes
* validation messages
* keyboard behavior
* focus handling

Avoid relying only on placeholders.

Every input should have:

* accessible label
* clear purpose

---

# BUTTON UX

Review:

* button hierarchy
* disabled states
* hover states
* loading states
* keyboard interaction

Avoid buttons that:

* appear clickable but do nothing
* fail silently

---

# SEARCH EXPERIENCE

Audit the global tool search.

Improve:

* search accuracy
* keyboard navigation
* speed
* result presentation

Support:

* tool names
* aliases
* keywords
* categories

---

Recommended keyboard support:

```text id="q1t4tp"
/
Ctrl + K
Cmd + K
Escape
Arrow Keys
Enter
```

---

# NAVIGATION

Review:

* sidebar
* breadcrumbs (if present)
* back navigation
* active states

Users should always understand:

* where they are
* what tool they are using
* how to return

---

# RESPONSIVE DESIGN

Perform a complete responsive audit.

Test:

## Desktop

* large monitors
* standard laptops

## Tablet

* portrait
* landscape

## Mobile

* small screens
* touch interaction

---

Check:

* navigation
* sidebar behavior
* forms
* buttons
* output containers
* code blocks
* tables
* long text

Fix:

* overflow
* clipping
* unreadable layouts
* unusable controls

---

# MOBILE-FIRST CONSIDERATIONS

Ensure:

* touch targets are large enough
* buttons are easy to press
* inputs are usable
* content does not require horizontal scrolling

---

# ACCESSIBILITY REQUIREMENTS

Perform an accessibility review based on WCAG principles.

---

# SEMANTIC HTML

Improve:

* headings
* landmarks
* sections
* forms
* buttons

Use proper elements:

Prefer:

```html id="st9n2p"
<button>
<nav>
<main>
<section>
<label>
```

instead of generic:

```html id="7em2xi"
<div onclick="">
```

---

# KEYBOARD ACCESSIBILITY

Everything important must work without a mouse.

Test:

* Tab navigation
* Enter
* Space
* Escape
* Arrow keys

---

# FOCUS MANAGEMENT

Ensure:

* visible focus indicators
* logical focus order
* no keyboard traps

---

# ARIA

Use ARIA only where necessary.

Avoid:

* unnecessary ARIA
* incorrect roles

Add where useful:

* aria-label
* aria-live
* aria-expanded
* aria-describedby

---

# SCREEN READER SUPPORT

Check:

* tool descriptions
* inputs
* buttons
* dynamic messages
* errors

---

# COLOR AND CONTRAST

Review:

* text contrast
* button contrast
* disabled states
* error states

Maintain the existing dark cyber aesthetic while keeping readability.

---

# REDUCED MOTION

Respect:

```css id="6l3h7q"
prefers-reduced-motion
```

Users who disable animations should get a reduced-motion experience.

---

# PERFORMANCE OPTIMIZATION

Perform a performance audit.

The application is a browser-based tool platform.

Performance directly affects user experience.

---

# INITIAL LOAD

Optimize:

* HTML size
* CSS size
* JavaScript execution
* unnecessary DOM work

Avoid:

* blocking operations
* unnecessary initialization
* loading unused code

---

# JAVASCRIPT PERFORMANCE

Review:

* event listeners
* memory usage
* repeated calculations
* expensive loops
* unnecessary DOM updates

Use when appropriate:

* event delegation
* lazy initialization
* debouncing
* throttling

---

# LARGE INPUT HANDLING

Tools should handle large data safely.

Review:

* JSON processing
* hashing
* encoding
* encryption

Avoid:

* freezing the browser
* blocking the UI unnecessarily

---

# WEB WORKERS

You may consider Web Workers only when justified.

Examples:

* very large hashing operations
* heavy cryptographic processing

Do not introduce them unnecessarily.

---

# CSS PERFORMANCE

Review:

* unused CSS
* duplicate rules
* expensive selectors
* unnecessary animations

Keep:

```text id="c4ap0w"
css/style.css
```

as the single stylesheet.

Do not split CSS files.

---

# MEMORY MANAGEMENT

Audit:

* event listeners
* timers
* observers
* large objects

Avoid memory leaks.

---

# BROWSER COMPATIBILITY

Support modern browsers:

* Chrome
* Edge
* Firefox
* Safari

---

Review compatibility of:

* Web Crypto API
* Clipboard API
* Fetch API
* AbortController
* BigInt
* CSS features
* Storage APIs

---

# PROGRESSIVE ENHANCEMENT

The application should degrade gracefully.

Examples:

If:

Clipboard API unavailable:

→ provide fallback behavior.

If:

Network API unavailable:

→ show useful error.

If:

Browser lacks feature:

→ explain limitation.

---

# SEO REQUIREMENTS

Because every tool has its own page, SEO must be considered per page.

---

# GLOBAL SEO

Review:

## Title

Should accurately describe the product.

Example:

```
NaaB Tools - Free Developer & Security Tools
```

---

## Meta Description

Should explain:

* what NaaB Tools is
* who it is for
* privacy-first nature

Avoid exaggerated claims.

---

## Canonical URL

Add where appropriate.

---

## Open Graph

Each important page should have:

* title
* description
* image
* URL

---

## Twitter Cards

Add appropriate metadata.

---

# TOOL PAGE SEO

Every tool page should have unique metadata.

Example:

JWT:

```text id="1uz0tc"
Title:
JWT Debugger - Decode and Analyze JWT Tokens | NaaB Tools
```

Description:

Explain the actual functionality.

---

Do not use:

* keyword stuffing
* misleading descriptions
* fake claims

---

# STRUCTURED DATA

Where appropriate, add schema markup.

Possible:

* SoftwareApplication
* WebApplication
* WebPage

Ensure:

Structured data matches reality.

---

# INTERNAL LINKING

Improve navigation between:

* homepage
* categories
* related tools

Example:

Security tools:

* JWT
* Reverse Shell
* Dork Builder

Developer tools:

* JSON
* Encoder
* Timestamp

---

# PWA CONSIDERATIONS

Evaluate whether PWA improvements are appropriate.

Possible improvements:

* installability
* offline behavior
* app metadata

However:

Do not introduce unnecessary complexity.

The single-file/static philosophy remains important.

---

# README DOCUMENTATION REQUIREMENTS

Create or improve:

```text id="yx6jwv"
README.md
```

The README should document:

---

# Project Overview

Explain:

* what NaaB Tools is
* project philosophy
* target users

---

# Architecture

Document:

* folder structure
* JavaScript organization
* tool separation
* shared utilities

---

# Development Guide

Explain:

* adding fixes
* modifying existing tools
* coding standards

---

# Security Model

Document:

* client-side processing
* privacy principles
* cryptography approach
* external requests

---

# Deployment Guide

Include:

* DirectAdmin deployment
* Apache compatibility
* static hosting requirements

---

# Browser Requirements

Document:

* supported browsers
* required APIs

---

# FINAL QUALITY REQUIREMENTS

Before completion verify:

## UX

✅ Consistent interface
✅ Clear feedback
✅ Mobile-friendly
✅ Keyboard accessible

## Performance

✅ Fast loading
✅ No unnecessary processing
✅ No obvious memory leaks

## SEO

✅ Metadata complete
✅ Tool pages optimized
✅ Structured information accurate

## Documentation

✅ README complete
✅ Architecture documented
✅ Deployment explained

---

# NaaB Tools — Complete Production Audit, Refactoring, Security Hardening & Optimization

## MASTER PROMPT — Part 5/5 (Final)

---

# IMPLEMENTATION RULES

After completing the audit phase, begin implementation.

Follow these rules strictly.

---

# CHANGE MANAGEMENT

Before changing any file:

Understand:

* Current purpose
* Dependencies
* Possible side effects

Do not modify files blindly.

---

# PRIORITY ORDER

Implement changes in this order:

## Phase 1 — Critical Problems

Fix:

* Security vulnerabilities
* Broken functionality
* Data leaks
* Incorrect cryptographic behavior
* Severe UX failures

---

## Phase 2 — Functional Improvements

Fix:

* Incorrect calculations
* Broken edge cases
* Browser compatibility problems
* Invalid outputs
* Missing validation

---

## Phase 3 — Architecture Improvements

Improve:

* Code organization
* Duplication
* Maintainability
* Reusability

---

## Phase 4 — UX Improvements

Improve:

* User feedback
* Accessibility
* Responsiveness
* Interaction quality

---

## Phase 5 — Optimization

Improve:

* Performance
* Loading behavior
* Memory usage
* Code efficiency

---

# CODE QUALITY REQUIREMENTS

All new or modified code must follow:

## Readability

Code should be:

* easy to understand
* logically organized
* consistently formatted

Avoid:

* unnecessary clever solutions
* extremely compressed code
* difficult one-liners

---

# NAMING

Use meaningful names.

Avoid:

```javascript
id="3eyw2c"
a()
x()
temp()
data2()
```

Prefer:

```javascript
id="ozqjv1"
calculateSubnetRange()
validateJWTToken()
generateSecurePassword()
```

---

# FUNCTIONS

Functions should:

* have a single responsibility
* avoid excessive size
* handle errors properly

Avoid giant functions.

---

# COMMENTS

Comments should explain:

* why something exists
* security decisions
* complicated logic

Do not comment obvious code.

Bad:

```javascript
id="3ah7mv"
// Add one to counter
counter++
```

Good:

```javascript
id="1m3t5s"
// Use crypto-safe randomness because passwords must not rely on predictable values.
```

---

# JAVASCRIPT MODULES

Because the project remains Vanilla JS without Build:

Use browser-native modules where appropriate:

```html
<script type="module">
```

or maintain a clean loading strategy.

Avoid:

* global namespace pollution
* duplicate function names
* hidden dependencies

---

# FILE ORGANIZATION RULES

Respect the final architecture.

Do not create random files.

Allowed:

```text
css/style.css

js/app.js

js/core/*

js/tools/*
```

Avoid:

```text
random.js
helper-final.js
utils-new.js
test2.js
```

---

# DEPENDENCY POLICY

External dependencies are allowed only when justified.

Before adding any dependency:

Evaluate:

1. Is native browser functionality enough?
2. Does the dependency improve security?
3. Does it improve reliability significantly?
4. Does it increase maintenance cost?

Prefer:

Native APIs.

Examples:

Preferred:

```javascript
crypto.subtle
crypto.getRandomValues()
fetch()
URL()
Intl API
```

Avoid unnecessary libraries.

---

# HTML REQUIREMENTS

Improve HTML where needed.

Every page should have:

* valid HTML5 structure
* semantic elements
* proper headings
* metadata
* accessibility attributes

Avoid:

* invalid markup
* duplicate IDs
* unnecessary wrappers

---

# CSS REQUIREMENTS

Keep:

```text
css/style.css
```

as the single stylesheet.

Improve:

* organization
* variables
* consistency
* responsiveness

Use:

* CSS custom properties
* logical grouping
* reusable patterns

Avoid:

* duplicate styles
* inline styles unless necessary

---

# TESTING STRATEGY

After implementation, perform comprehensive testing.

---

# FUNCTIONAL TESTING

For every tool verify:

## Basic Usage

Example:

Input:

valid data

Expected:

correct output

---

## Invalid Input

Example:

malformed data

Expected:

clear error

---

## Empty Input

Expected:

helpful message

---

## Edge Cases

Test:

* minimum values
* maximum values
* unusual characters
* Unicode
* large inputs

---

# SECURITY TESTING

Perform manual security testing.

Check:

## XSS

Test inputs containing:

```html
<script>alert(1)</script>
```

Verify:

* no execution
* safe rendering

---

## HTML Injection

Test:

```html
<img src=x onerror=alert(1)>
```

Verify:

safe output.

---

## Malformed Data

Test:

* invalid JSON
* invalid JWT
* corrupted ciphertext
* invalid encodings

---

## Resource Abuse

Test:

* very large inputs
* repeated actions
* extreme values

Ensure:

browser remains responsive.

---

# CRYPTOGRAPHIC TESTING

For crypto-related tools:

Verify:

* known test vectors
* interoperability
* correct errors

---

# CROSS-BROWSER TESTING

Test on:

* Chrome
* Edge
* Firefox
* Safari

Verify:

* layout
* JavaScript execution
* browser APIs
* clipboard
* crypto functionality

---

# RESPONSIVE TESTING

Verify:

* desktop
* tablet
* mobile

Check:

* no horizontal overflow
* readable text
* usable controls

---

# SEO TESTING

Verify:

* titles
* descriptions
* headings
* metadata
* structured data

---

# FINAL AUDIT PROCESS

After all modifications:

Perform a second complete audit.

Compare:

Before:

* problems found
* risks
* weaknesses

After:

* fixes applied
* improvements made
* remaining limitations

---

# FINAL REPORT FORMAT

Provide a detailed final report.

Use this structure:

---

# 1. Executive Summary

Explain:

* overall project condition
* major improvements
* production readiness status

---

# 2. Initial Audit Findings

Table:

| Category | Issue   | Severity | Status |
| -------- | ------- | -------- | ------ |
| Security | Example | High     | Fixed  |
| UX       | Example | Medium   | Fixed  |

---

# 3. Changes Implemented

Group by:

## Architecture

Examples:

* file organization
* shared utilities

## Security

Examples:

* validation
* crypto fixes
* XSS prevention

## Tools

Examples:

* JWT improvements
* AES fixes
* CIDR corrections

## UX/UI

Examples:

* feedback
* accessibility

## Performance

Examples:

* optimization

---

# 4. Tool-by-Tool Report

For each tool:

Example:

## JWT Tool

Before:

* issue

Changes:

* improvement

After:

* result

---

# 5. Security Report

Include:

* vulnerabilities fixed
* security improvements
* remaining considerations

---

# 6. Performance Report

Include:

* loading improvements
* runtime improvements
* optimization details

---

# 7. SEO Report

Include:

* metadata changes
* page improvements
* indexing considerations

---

# 8. Testing Report

Include:

* browsers tested
* scenarios tested
* edge cases tested

---

# 9. Remaining Recommendations

Only include:

future improvements.

Do not implement them unless requested.

---

# PRODUCTION READINESS CHECKLIST

Before completion:

Confirm:

## Architecture

✅ Multi-page structure
✅ Clean separation
✅ No unnecessary complexity

## Technology

✅ Vanilla JS
✅ No build system
✅ No framework
✅ Static hosting compatible

## Security

✅ No critical vulnerabilities
✅ Safe input handling
✅ Secure randomness
✅ Safe DOM operations

## Tools

✅ Existing tools improved
✅ No unnecessary tools added
✅ Edge cases handled

## UX

✅ Consistent interface
✅ Responsive
✅ Accessible
✅ Clear feedback

## SEO

✅ Metadata complete
✅ Tool pages optimized
✅ Internal linking improved

## Documentation

✅ README updated
✅ Deployment documented
✅ Architecture explained

---

# FINAL INSTRUCTION

Do not stop after analysis.

Do not only provide suggestions.

Perform the actual implementation.

Your objective is:

> Transform the existing NaaB Tools project into a secure, polished, maintainable, privacy-first, production-ready Vanilla JavaScript tool platform while preserving its current identity and avoiding unnecessary complexity.

Before making any major architectural decision not covered by this document:

Ask for clarification.

Otherwise:

Proceed with the audit, implementation, testing, and final report.

---

# END OF MASTER PROMPT

# SUPPLEMENTAL DIRECTIVE — UI PRESERVATION, CONTROLLED MIGRATION & TWO-PHASE IMPLEMENTATION

This section is an explicit clarification and extension of the requirements above.

It exists to remove ambiguity around two particularly important areas:

1. **The original NaaB Tools UI must be preserved.**
2. **The final architecture must be multi-page and modular.**

These requirements are mandatory.

---

# 1. UI PRESERVATION IS A HARD REQUIREMENT

The existing NaaB Tools UI is the product's established identity.

Do NOT redesign it.

Do NOT replace it with a new design system.

Do NOT modernize the visual design merely because a newer design appears cleaner or more professional.

Do NOT reinterpret the existing interface.

The goal is:

> **Preserve the existing NaaB Tools appearance and improve it only where there is a real technical, usability, accessibility, responsiveness, or consistency problem.**

The desired result is:

```text
Existing NaaB Tools UI
        +
Necessary UI fixes
        +
Necessary UX improvements
        +
Accessibility improvements
        +
Responsive improvements
```

NOT:

```text
Existing NaaB Tools
        ↓
Complete redesign
```

---

# 2. ORIGINAL UI IS THE VISUAL SOURCE OF TRUTH

When making UI decisions, treat the original NaaB Tools implementation as the visual baseline.

Use it as the reference for:

* colors
* typography
* spacing
* dimensions
* cards
* borders
* border radius
* shadows
* buttons
* inputs
* selectors
* output areas
* header
* sidebar
* navigation
* footer
* tool layouts
* information density
* animations
* responsive behavior
* visual hierarchy

The current/refactored implementation must NOT automatically become the new visual baseline.

When a visual difference exists between the original and current implementation, ask:

> Is this difference required to fix a real problem?

If the answer is NO:

> Prefer the original appearance.

---

# 3. UI CHANGES MUST BE JUSTIFIED

Every significant UI change should fall into one of these categories:

### REQUIRED

Necessary to fix:

* broken functionality
* accessibility problems
* responsive problems
* usability problems
* browser compatibility problems
* security-related presentation problems

### CONSISTENCY

Necessary to make separate pages feel like one product.

### OPTIONAL

Purely aesthetic changes.

OPTIONAL aesthetic changes should generally NOT be implemented.

Do not change UI simply because:

* it looks more modern
* another layout is cleaner
* another design is more fashionable
* a component could look better
* a different spacing system seems nicer
* a different navigation pattern seems preferable

The original design should win unless there is a concrete technical reason to change it.

---

# 4. PRESERVE THE CURRENT VISUAL LANGUAGE

The final product should continue to look unmistakably like NaaB Tools.

Preserve the existing:

* dark cyber/security identity
* branding
* visual hierarchy
* layout philosophy
* component language
* navigation philosophy
* information density

Do not introduce:

* glassmorphism
* excessive gradients
* excessive glow
* unnecessary neon effects
* excessive animations
* decorative particles
* unrelated visual effects
* unrelated modern UI patterns

unless they already exist in the original product and are part of its identity.

---

# 5. MULTI-PAGE ARCHITECTURE IS ALSO A HARD REQUIREMENT

The final implementation MUST remain a multi-page static web application.

Do NOT convert the project back into a SPA.

Do NOT merge all tools into one `index.html`.

Do NOT place every tool panel into the homepage.

Do NOT use one HTML document containing all tool interfaces.

Each tool must have its own HTML page.

For example:

```text
/encoder/index.html
/hash/index.html
/aes/index.html
/revshell/index.html
/dork/index.html
/jwt/index.html
/ipdns/index.html
/cidr/index.html
/json/index.html
/ts/index.html
/pwgen/index.html
/uuid/index.html
```

The root:

```text
/index.html
```

must remain the homepage.

---

# 6. IMPORTANT DISTINCTION: VISUAL STRUCTURE VS FILE STRUCTURE

The original product's UI structure should be preserved visually.

The file architecture should be improved independently.

This means:

```text
VISUAL STRUCTURE
→ preserve original

FILE / CODE STRUCTURE
→ improve according to target architecture
```

Do not assume that preserving the UI requires keeping the monolithic HTML architecture.

Likewise, do not assume that modularizing the project requires redesigning the UI.

These are separate concerns.

---

# 7. RECOMMENDED IMPLEMENTATION STRATEGY: TWO PHASES

Because the project is currently monolithic and the target architecture introduces multiple HTML pages, separate JavaScript modules, shared utilities, and shared assets, performing the entire migration in one large operation increases the risk of:

* broken references
* lost functionality
* visual regressions
* incorrect relative paths
* duplicated logic
* missing event handlers
* broken state handling
* incomplete tool migrations
* security regressions

Therefore, unless the complete migration can be performed safely without introducing these risks, implement the work in TWO CONTROLLED PHASES.

---

# PHASE 1 — STRUCTURAL EXTRACTION

## Objective

Separate the existing monolithic project into independent tool pages while preserving the existing implementation as much as possible.

The priority of Phase 1 is:

> **Separation without redesign.**

Do NOT attempt aggressive refactoring in Phase 1.

---

## PHASE 1 TARGET STRUCTURE

Create the directory and HTML separation required for the tools.

Conceptually:

```text
naab-tools/
│
├── index.html
│
├── encoder/
│   └── index.html
│
├── hash/
│   └── index.html
│
├── aes/
│   └── index.html
│
├── revshell/
│   └── index.html
│
├── dork/
│   └── index.html
│
├── jwt/
│   └── index.html
│
├── ipdns/
│   └── index.html
│
├── cidr/
│   └── index.html
│
├── json/
│   └── index.html
│
├── ts/
│   └── index.html
│
├── pwgen/
│   └── index.html
│
├── uuid/
│   └── index.html
│
├── css/
│   └── style.css
│
├── js/
│   └── app.js
│
└── assets/
```

During Phase 1:

> **Keep JavaScript in a single shared `js/app.js` file.**

Do NOT yet split JavaScript into:

```text
js/core/
js/tools/
```

That separation belongs to Phase 2.

---

# PHASE 1 — HTML SEPARATION RULES

Each tool must be moved into its own HTML document.

Example:

```text
Original:
one monolithic HTML
    ↓
Tool panel: JWT

Phase 1:
jwt/index.html
    ↓
JWT UI only
```

The same applies to every existing tool.

The root homepage:

```text
index.html
```

should contain only:

* landing page
* product introduction
* tool discovery
* tool categories
* search/navigation
* homepage content
* shared shell where appropriate

It should NOT contain all complete tool implementations.

---

# PHASE 1 — PRESERVE EXISTING TOOL HTML

When extracting a tool into its own page:

> Keep its existing HTML structure as close as possible.

Do not redesign the tool.

Do not rewrite the tool's markup solely because it is being moved.

Do not create a new component hierarchy unless required.

Prefer:

```text
extract existing UI
```

over:

```text
rebuild UI
```

---

# PHASE 1 — SINGLE CSS FILE

Use:

```text
css/style.css
```

as the shared stylesheet.

Do NOT create separate stylesheets for every tool.

Do NOT redesign the CSS.

Move or consolidate the existing styles into the shared stylesheet while preserving visual output.

At the end of Phase 1:

> All pages should use the same shared CSS.

---

# PHASE 1 — SINGLE JS FILE

Use:

```text
js/app.js
```

as the shared JavaScript file during this phase.

The goal is NOT to fully modularize JavaScript yet.

Instead:

* move the existing logic safely
* separate tool initialization logically
* preserve functionality
* prevent duplicate execution
* ensure each page initializes only the tool it needs
* keep shared functionality available

Do not aggressively refactor the JavaScript architecture during this phase.

---

# PHASE 1 — NAVIGATION

Convert tool navigation into normal page navigation.

For example:

```text
JWT → /jwt/
AES → /aes/
JSON → /json/
Hash → /hash/
```

Do not simulate multiple pages using hidden panels.

Do not use SPA routing to keep everything in one HTML document.

Use real HTML pages and normal navigation.

---

# PHASE 1 — SHARED UI

All tool pages should preserve the same global visual shell where appropriate:

* header
* branding
* sidebar
* search
* theme toggle
* footer
* responsive behavior

The shell should remain visually consistent with the original implementation.

---

# PHASE 1 — RELATIVE PATHS

This is critical.

Because tools now live inside subdirectories, verify every path.

For example:

From:

```text
/index.html
```

a stylesheet might be:

```text
css/style.css
```

while from:

```text
/jwt/index.html
```

the correct relative path may be:

```text
../css/style.css
```

Likewise verify:

* JavaScript paths
* image paths
* favicon
* OpenGraph assets
* internal links
* navigation links
* imports
* form actions if present

No broken relative path is acceptable.

---

# PHASE 1 — SECURITY PRESERVATION

Do NOT sacrifice security to simplify the extraction.

Preserve:

* CSP
* XSS protections
* input validation
* safe output handling
* secure randomness
* cryptography
* clipboard protections
* storage protections
* network protections
* error handling

Structural separation must not create security regressions.

---

# PHASE 1 — PHASE 1 ACCEPTANCE CRITERIA

Do not proceed to Phase 2 until all of the following are true:

### Architecture

✅ Each existing tool has its own HTML page.

✅ Root `index.html` is only the homepage.

✅ The project is multi-page.

✅ No SPA merge exists.

✅ No tool was accidentally omitted.

### UI

✅ The original visual appearance is preserved.

✅ No unnecessary redesign occurred.

✅ Tool layouts remain visually recognizable.

✅ Header/sidebar/footer remain consistent.

### Functionality

✅ Every tool still works.

✅ Navigation works.

✅ Theme works.

✅ Search works.

✅ Mobile behavior works.

✅ Copy functions work.

✅ Error handling works.

### Technical

✅ All CSS references work.

✅ All JS references work.

✅ All asset references work.

✅ Relative paths work from every tool directory.

✅ No obvious JavaScript errors remain.

✅ No obvious broken links remain.

---

# PHASE 2 — MODULAR ARCHITECTURE

Only AFTER Phase 1 is stable and validated, proceed with the deeper architectural refactor described in the main prompt.

Phase 2 introduces the final modular architecture:

```text
js/
├── app.js
│
├── core/
│   ├── storage.js
│   ├── clipboard.js
│   ├── ui.js
│   ├── toast.js
│   └── validators.js
│
└── tools/
    ├── encoder.js
    ├── hash.js
    ├── aes.js
    ├── revshell.js
    ├── dork.js
    ├── jwt.js
    ├── ipdns.js
    ├── cidr.js
    ├── json.js
    ├── ts.js
    ├── pwgen.js
    └── uuid.js
```

---

# PHASE 2 OBJECTIVE

Phase 2 is about:

* code organization
* maintainability
* separation of concerns
* shared utilities
* reusable functionality
* security-sensitive code isolation
* performance
* readability

Phase 2 is NOT an opportunity to redesign the UI.

---

# PHASE 2 — TOOL MODULES

Each existing tool should have its own JavaScript module.

For example:

```text
js/tools/jwt.js
```

should contain JWT-specific logic.

It should NOT contain unrelated:

* AES logic
* JSON logic
* UUID logic
* CIDR logic

The same rule applies to every tool.

---

# PHASE 2 — CORE MODULES

Move genuinely shared functionality into:

```text
js/core/
```

Examples:

```text
storage.js
clipboard.js
ui.js
toast.js
validators.js
```

Only shared logic belongs there.

Do not create a generic utility module containing unrelated functionality merely to reduce file count.

---

# PHASE 2 — APP.JS

`app.js` should remain responsible for global application concerns such as:

* initialization
* shared navigation behavior
* theme
* search
* mobile navigation
* common application configuration
* shared global event handling

Do not turn `app.js` back into a giant tool implementation file.

---

# 8. DO NOT DUPLICATE TOOL LOGIC ACROSS PAGES

A tool's HTML page should contain its UI.

Its JavaScript implementation should live in the corresponding tool module.

Do not copy the same tool logic into every HTML page.

Do not create separate slightly-different implementations of the same tool.

---

# 9. NO UI REDESIGN DURING PHASE 2

This is especially important.

Even during the deeper architectural refactor:

> **Do not redesign the UI.**

Architecture changes should happen behind the UI.

The ideal implementation is:

```text
Same UI
+
Different internal code organization
```

not:

```text
Different UI
+
Different internal architecture
```

---

# 10. PRESERVE BEHAVIOR

Architecture refactoring must preserve the user's existing experience.

Do not unintentionally change:

* button behavior
* form behavior
* output formatting
* navigation
* tool ordering
* sidebar behavior
* search behavior
* theme behavior
* keyboard interactions
* error presentation

unless a change is specifically required by:

* security
* correctness
* accessibility
* responsiveness
* browser compatibility

---

# 11. SECURITY FIXES TAKE PRIORITY

If a conflict occurs between preserving old behavior and fixing a genuine security vulnerability:

> Security wins.

However, preserve the original UI presentation wherever technically possible.

For example:

```text
Security implementation:
    may change

Visual interface:
    should remain the same
```

---

# 12. PERFORMANCE IMPROVEMENTS

Keep legitimate improvements such as:

* chunked file processing
* lower memory usage
* asynchronous operations
* improved network concurrency
* unnecessary DOM work reduction

But do not change visible behavior unless necessary.

---

# 13. VISUAL REGRESSION CHECK AFTER EACH PHASE

At the end of Phase 1:

Compare the new multi-page application against the original UI.

At the end of Phase 2:

Repeat the comparison.

The result should remain visually equivalent or extremely close to the original.

Check:

* homepage
* tool pages
* header
* sidebar
* cards
* forms
* controls
* output blocks
* footer
* responsive layouts
* mobile navigation
* theme

---

# 14. STOP CONDITIONS

During implementation, STOP and re-evaluate rather than proceeding blindly if you encounter:

* major loss of original UI
* large unexpected layout changes
* broken tool functionality
* widespread path failures
* security regressions
* architecture that requires significant duplication
* inability to preserve behavior safely
* unclear ownership of shared code
* need for a completely new routing system

Do not solve architectural uncertainty by inventing a new architecture.

Prefer the simplest solution consistent with the requirements.

---

# 15. CHANGE MINIMIZATION RULE

For every modification, ask:

> "Is this necessary to achieve the required architecture, security, correctness, performance, accessibility, or maintainability improvement?"

If the answer is NO:

> Do not make the change.

Especially avoid unnecessary visual changes.

---

# 16. FINAL ARCHITECTURAL ACCEPTANCE TEST

The final project MUST conceptually satisfy:

```text
Homepage
    ↓
/index.html

Tool
    ↓
/tool-name/index.html

Shared styling
    ↓
/css/style.css

Global application logic
    ↓
/js/app.js

Shared functionality
    ↓
/js/core/*

Tool-specific logic
    ↓
/js/tools/*
```

There must be no requirement for a single giant HTML document containing every tool.

There must be no requirement for SPA routing.

There must be no requirement for a build system.

The project must remain deployable as a static website.

---

# 17. FINAL PRODUCT PRINCIPLE

The final NaaB Tools project should be understood as:

```text
ORIGINAL NaaB TOOLS
        +
SAME VISUAL IDENTITY
        +
SAME USER EXPERIENCE
        +
SEPARATE TOOL PAGES
        +
MODULAR JAVASCRIPT
        +
SHARED CSS
        +
SECURITY HARDENING
        +
BUG FIXES
        +
PERFORMANCE IMPROVEMENTS
        +
ACCESSIBILITY IMPROVEMENTS
```

Not:

```text
ORIGINAL NaaB TOOLS
        ↓
REDESIGN
        ↓
NEW UX
        ↓
NEW PRODUCT
```

---

# 18. FINAL NON-NEGOTIABLE RULES

These rules override ambiguous interpretations elsewhere in the prompt:

1. **Do not redesign the UI.**
2. **Preserve the original visual appearance as closely as possible.**
3. **Make UI improvements only when there is a concrete justification.**
4. **Keep the project multi-page.**
5. **Do not merge tool pages into `index.html`.**
6. **Do not convert the project back to an SPA.**
7. **Use Phase 1 for safe HTML/CSS/structure separation.**
8. **Use Phase 1 with one shared JS file and one shared CSS file.**
9. **Use Phase 2 for the deeper JavaScript modularization.**
10. **Do not lose security or correctness improvements between phases.**
11. **Do not add unrelated features.**
12. **Do not perform another unnecessary rewrite.**
13. **Validate Phase 1 before beginning Phase 2.**
14. **Perform a final visual regression review after Phase 2.**

The ultimate goal is:

> **Keep the NaaB Tools users see the same product they already know, while making the codebase significantly cleaner, safer, more maintainable, and properly modular underneath.**

Implement this direction directly.
