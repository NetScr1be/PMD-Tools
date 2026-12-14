# Development Standards v5.13.0
*Environment-Aware Security with PWA-First Architecture, Modular Plugin System, Technology Stack Policy, and Comprehensive Standards*

## DCMI Metadata

```yaml
dcterms:
  identifier: "DOC-STANDARD-001"
  title: "Development Standards v5.13.0"
  creator: "Patrick Boake <patrick@boake.ca>"
  created: "2025-09-22T20:45:00Z"
  modified: "2026-12-13T02:00:00Z"
  version: "5.13.0"
  type: "development-standard"
  format: "markdown"
  description: "Environment-aware development standards with PWA-first architecture, modular plugin system, tiered standards architecture (Level 0-3), semantic versioning requirements, document changelog standards, table of contents in DCMI headers, file naming conventions, comprehensive logging standards with implementation detail, operational logging timestamps, code modularity principles, open technology stack requirements with prohibited technologies, technology stack and scope policy (approved tiers, governance rules, infrastructure stack decisions with CLI-accessible password manager interface requirement supporting BitWarden CLI and KeePassXC CLI), external file integrity system, admin interface requirements, enhanced validation and compliance, compliance framework support, and implementation excellence"
  subject: "development-standards, security, pwa, modular-architecture, tiered-architecture, semantic-versioning, changelog, file-naming, file-integrity, admin-interface, documentation, logging, technology-stack, technology-stack-policy, timestamps, code-modularity, compliance, validation"
  coverage: "development-methodology, security-framework, compliance, technology-policy, code-organization, progressive-web-apps"
  conformsTo: "ISO-8601, NIST-SP-800-218, CCCS-Medium, PCI-DSS, FISMA, HIPAA, SOX"
  tableOfContents:
    - "[Document Information](#document-information)"
    - "[Overview](#overview)"
    - "[Core Philosophy](#core-philosophy)"
    - "[Tiered Standards Architecture](#tiered-standards-architecture)"
    - "[Open Technology Stack Requirements](#open-technology-stack-requirements)"
    - "[Technology Stack and Scope Policy](#technology-stack-and-scope-policy)"
    - "[PWA-First Architecture](#pwa-first-architecture)"
    - "[Modular Plugin System](#modular-plugin-system)"
    - "[DCMI Metadata Standards](#dcmi-metadata-standards)"
    - "[Semantic Versioning for Software Components](#semantic-versioning-for-software-components)"
    - "[File Naming Standards](#file-naming-standards)"
    - "[Document Changelog Requirement](#document-changelog-requirement)"
    - "[Table of Contents in DCMI Headers](#table-of-contents-in-dcmi-headers)"
    - "[Code Modularity Principles](#code-modularity-principles)"
    - "[File Integrity Standards](#file-integrity-standards)"
    - "[Operational Logging Standards](#operational-logging-standards)"
    - "[Admin Interface Requirements](#admin-interface-requirements)"
    - "[Documentation Standards](#documentation-standards)"
    - "[Security Framework](#security-framework)"
    - "[Security Scanning Policy](#security-scanning-policy)"
    - "[Standard Project Structure](#standard-project-structure)"
    - "[Environment Transition Management](#environment-transition-management)"
    - "[Enhanced Validation and Compliance](#enhanced-validation-and-compliance)"
    - "[Compliance Framework Support](#compliance-framework-support)"
    - "[Implementation Excellence](#implementation-excellence)"
    - "[Document Changelog](#document-changelog)"
  
dev:
  confidence: "4/5"
  status: "production"
  reviewRequired: false
  environment: "production"
```

---

## 📋 Document Information

**Document Version**: v5.13.0  
**Release Date**: December 13, 2026  
**Last Modified**: December 13, 2026  
**Breaking Changes**: Yes  
**Migration Required**: Yes - revert of v5.11.0. Any project that started editing versioned files in place for minor/patch bumps (filename carrying MAJOR version only) on the strength of v5.11.0 must go back to creating a new file with the full semantic version for every bump, no exceptions. For the deploy-manifest-churn problem v5.11.0 was trying to solve, use a stable symlink (see new §Avoiding Deploy-Manifest Churn Without Editing In Place) instead of changing the versioning rule.

### Version History

| Version | Date | Changes | Breaking |
|---------|------|---------|----------|
| v5.13.0 | 2026-12-13 | **Reverts v5.11.0.** That version allowed in-place edits for minor/patch changes (MAJOR-only filenames), reasoning that full-semver-per-file was pure citation churn. Within the same session it was adopted, this was directly responsible for an already-committed, already-published file being edited in place -- twice -- because nothing in the new workflow forced a new file to exist before an edit happened. The new-file-per-version rule was load-bearing as a mechanical safety property (can't edit a file that doesn't exist yet), not just an audit-trail nicety, and v5.11.0 removed the actual protection while keeping the paper trail. Version Increment Policy and File Naming Integration both reverted to always-new-file, full-semver-in-filename, no exceptions. The real problem v5.11.0 was solving (deploy manifests needing a manual edit on every version bump) is addressed instead by a new §Avoiding Deploy-Manifest Churn Without Editing In Place: reference a stable symlink/config value, not the exact versioned filename, so only the symlink needs updating per version. §No Hardcoded Mutable Values (v5.12.0) is unaffected and retained. | Yes |
| v5.12.0 | 2026-12-13 | Added §No Hardcoded Mutable Values under Document Changelog Requirement: any value that could reasonably change (path, username, exclude list, threshold, special-cased name) must live in config, not as a literal in a script. Not limited to personal/path values -- a hardcoded list of "things to treat specially" is the same problem with no username anywhere in it. Rationale is explicit that this earns a place here (same bar as Config File Value Traceability) because the mistake recurred within a single session (`night-manager#16`) immediately after being directly discussed, in a script written specifically to catch configuration drift -- "it's obvious common sense, doesn't need writing down" did not hold up in practice. | No |
| v5.11.0 | 2026-12-13 | Resolved a real self-contradiction in this document: "Version Increment Policy" directed a new file per version with full semver in the filename (its own worked example: `CORE-LOGGER-001-v1.0.0.js` -> `-v1.0.1.js`), directly contradicting "File Naming Integration" a few sections later, which specifies MAJOR-only filenames (`CORE-LOGGER-001-v1.js` covers all of v1.x.x). Found via real friction, not inspection: two active projects (`psi-tool-suite`, `night-manager`) had been following the full-semver interpretation all along, creating a new file and a new deploy-script symlink/manifest line for every single minor/patch bump -- real, ongoing maintenance overhead (`psi-tool-suite#22`) for a convention this document never actually required that way. "Version Increment Policy" rewritten to match "File Naming Integration": filename is stable across minor/patch changes (edit in place, bump the DCMI `version:` field + changelog only); a new file is created, and the old one `git rm`'d, only on a MAJOR/breaking version. Marked breaking because it changes the expected filename convention for existing projects that had been following the (incorrect, self-contradicted) full-semver-per-file pattern -- no action required for anything already using MAJOR-only filenames. | Yes |
| v5.10.0 | 2026-11-19 | Added §Log Line Provenance under CLI Tool Logging: every log line must identify the component's version, not just its name (`tool-name vX.Y.Z`). Real incident (`night-manager`, 2026-11-19): reconstructing which version of a component produced a historical log line required separate git-log/symlink archaeology, since the log line only named the component, not its version. | No |
| v5.9.0 | 2026-11-13 | Added §Config File Value Traceability under Document Changelog Requirement: config files must make each tunable value traceable to the ticket that decided it (structured `ticket` field for JSON, inline comment for formats that support them). Also brought the repo into actual compliance with v5.8.0's own stated policy for the first time -- v5.5.0 through v5.8.0 had all remained in the working tree despite that version's policy requiring `git rm` in the same commit; removed as part of this version. Implementation: PWA-Factory/development-standards-and-methods#28. | No |
| v5.8.0 | 2026-10-18 | Version Increment Policy revised: git is the archive. New version = new file (copying what is relevant), old version removed with `git rm` in the same commit. Old versions no longer kept in the working tree. | No |
| v5.7.3 | 2026-06-07 | Added §CLI Tool Logging under Operational Logging Standards: Python CLI tools log to stderr on every exit path using the standard logging module; format, levels, and exit path rule defined. | No |
| v5.7.2 | 2026-04-06 | Added §Security Scanning Policy: local scanning as primary gate, GitLab as secondary. Approved tools (gitleaks, shellcheck, bandit, semgrep, pip-audit), pass criteria, pre-push hook policy, secret management rule. Implementation: NetScr1be/linux-sysadmin#34. | No |
| v5.7.1 | 2026-04-06 | Amended §Infrastructure Stack: key management entry changed from "BitWarden CLI" to "CLI-accessible password manager" with BitWarden CLI and KeePassXC CLI as approved implementations. Interface requirement is the standard, not the tool. | No |
| v5.7.0 | 2026-04-06 | Added Technology Stack and Scope Policy: approved tier table (Shell→Python→HTML/CSS/JS→Web APIs→JSON→SQLite→WebAssembly), stack governance rules, infrastructure stack decisions (Lighttpd, WireGuard, BitWarden CLI). | No |
| v5.6.0 | 2026-04-06 | Restored: Tiered Standards Architecture, Comprehensive Logging Standards (with implementation detail), Enhanced Validation and Compliance, Compliance Framework Support, Implementation Excellence, Prohibited Technologies. Merged timestamp format into restored logging section. | No |
| v5.5.0 | 2026-02-06 | Added PWA-first architecture, modular plugin system, version increment policy, formatted overview with bullets | No |
| v5.4.0 | 2026-02-06 | Added semantic versioning requirements, document changelog requirement, table of contents in DCMI headers | Yes |
| v5.3.2 | 2025-11-07 | Corrected file naming: dots in versions, hyphens as separators | Yes |
| v5.3.1 | 2025-11-07 | Removed arbitrary line count limits, focused on single responsibility principles | No |
| v5.3.0 | 2026-01-14 | Added operational logging timestamp standard distinct from DCMI metadata | No |
| v5.2.0 | 2025-09-24 | Restored open technology stack requirements | No |
| v5.1.1 | 2025-09-24 | Fixed file integrity with external `.sha256` files approach | No |
| v5.1.0 | 2025-09-23 | Added comprehensive logging standards, expanded compliance frameworks | No |
| v5.0.0 | 2025-09-22 | Added file integrity, admin interface, documentation standards, ISO 8601 timestamps | No |
| v4.0.0 | 2025-09-21 | Added mandatory code naming standards for all compliance levels | Yes |
| v3.1.0 | 2025-07-24 | Environment-aware security, PWA template integration | No |
| v3.0.0 | 2025-07-24 | Tiered architecture, DCMI metadata, confidence tracking | Yes |
| v2.1.0 | - | Documentation-first approach, file naming standards, technology stack requirements | No |

### New in v5.8.0

**Version Increment Policy revised — git is the archive**:
- Existing versioned files are still never edited; a new version is still a new file
- The old version is removed with `git rm` in the same commit, referencing the ticket
- Old versions live in git history, not in the working tree

### New in v5.7.2

**Security Scanning Policy**:
- Local scanning defined as primary gate; GitLab CI as secondary layer
- Approved tools: gitleaks (secrets), shellcheck (shell), bandit (Python), semgrep (JS), pip-audit (Python deps)
- Tools are conditional — only run if relevant file types exist in the project
- Pre-push hook is the enforcement mechanism; template and installer in NetScr1be/linux-sysadmin#34
- Secret management rule formalised: secrets never in source files; retrieved from CLI-accessible password manager at runtime

### Changes in v5.7.1

**Infrastructure Stack amendment — key management**:
- Entry changed from "BitWarden CLI" to "CLI-accessible password manager"
- BitWarden CLI and KeePassXC CLI both approved implementations
- The interface requirement (CLI-accessible, no GUI dependency) is the standard — the backing tool is swappable
- Rationale: BitWarden points to a live vault; KeePassXC opens a local `.kdbx` file directly, no account required — both satisfy the interface contract

### New Features in v5.7.0

**Technology Stack and Scope Policy**:
- Approved technology tier table — Shell → Python → HTML/CSS/JS → Web APIs → JSON → SQLite → WebAssembly exit ramp
- Stack governance rules: PoC/MVP constraint, flat stack preference, ticket-gated additions, evaluation triggers
- Rust grandfathered; Go requires ticket before use
- Infrastructure stack decisions codified: Lighttpd (web server), WireGuard (VPN + inter-service), BitWarden CLI (key management)

### New Features in v5.5.0

**PWA-First Architecture**:
- Minimal PoC/MVP structure with PWA capabilities from day one
- Progressive enhancement from basic HTML/CSS/JS
- Service worker for offline capability
- Manifest for installability
- No heavy dependencies unless justified

**Modular Plugin System**:
- Optional modules added as needed (payments, visualization, database, testing)
- Configuration-driven module loading
- Plugin catalog for common functionality
- Clean separation between core app and optional features
- Avoid dependency bloat in PoC/MVP phase

**Version Increment Policy**:
- Never update files in place - always create new version
- Automatic audit trail through version history
- Storage is cheap, mistakes are expensive
- Clear rollback path when needed

**Documentation Improvements**:
- Table of contents with markdown anchor links
- Formatted overview with bullets and whitespace
- Better readability for large documents

## 🚀 Overview

**Development Standards v5.7.2** adds §Security Scanning Policy, defining local scanning as the primary security gate before code reaches the remote repo.

**Key Features**:

- **PWA-First**: Start with minimal Progressive Web App structure (HTML, CSS, JS, manifest, service worker)
- **Modular Plugins**: Add functionality as needed through optional modules (payments, visualization, database)
- **Version Discipline**: New version = new file; old version removed with `git rm`. Git is the archive
- **Semantic Versioning**: Clear MAJOR.MINOR.PATCH versioning for all software components
- **Document Excellence**: Built-in changelogs, ToC with links, DCMI metadata
- **File Naming**: Consistent DCMI-compliant naming with dots in versions
- **Operational Logging**: Human-readable timestamps for troubleshooting
- **Code Modularity**: Single responsibility principle over arbitrary size limits
- **Open Technology**: Web standards and open source tools only
- **Security Framework**: Environment-aware security scaling with data sensitivity

**Previous Capabilities Maintained**:

- External file integrity system with SHA-256 checksums
- Standardized admin interfaces for production environments
- Comprehensive logging with multiple severity levels
- Complete documentation requirements by environment level
- Compliance framework support (PCI-DSS, FISMA, HIPAA, SOX)

### Core Philosophy

**The Einstein Standard**: *"If you can't explain it simply, you don't understand it well enough."*

**Environment-Aware Development**: Security requirements scale with data sensitivity and project maturity.

**K.I.S.S. Principle**: Use simple, industry-standard approaches over complex custom solutions.

**Open Technology Stack**: Use open source tools and web standards to maintain transparency, sustainability, and cost control.

**Code Modularity**: Small, focused modules enable AI-assisted development, effective code review, and maintainable systems.

**Documentation Excellence**: Self-contained, versioned documentation with built-in change tracking.

**PWA-First**: Start minimal, add complexity only when justified by actual need.

**Version Discipline**: Create new versions as new files, remove the old with `git rm`. Git is the archive.

## 🎯 Tiered Standards Architecture

### Level 0 - Exploration
**Purpose**: PoC/Spikes with mock data  
**Environment**: Mock/Test only  
**Security**: Minimal credential scanning  
**Documentation**: Plain language summary, basic specifications  
**Technology**: Core stack + approved visualization libraries

### Level 1 - Development
**Purpose**: MVP with development data  
**Environment**: Mock/Development  
**Security**: Basic PII detection, data source tracking  
**Documentation**: Technical documentation, DCMI compliance  
**Technology**: Core stack + testing frameworks + build tools

### Level 2 - Integration
**Purpose**: Beta with staging data  
**Environment**: Development/Staging  
**Security**: Full privacy scanning, access controls  
**Documentation**: API references, integration documentation  
**Technology**: Full approved stack + utility libraries as needed

### Level 3 - Production
**Purpose**: Live system with production data  
**Environment**: Staging/Production  
**Security**: Complete compliance framework  
**Documentation**: Complete documentation suite, compliance docs  
**Technology**: Production-ready stack with performance optimization

## 🛠️ Open Technology Stack Requirements

### Core Technology Principles

**Frontend Technologies**:
- **HTML5**: Semantic markup and modern web standards
- **JavaScript (ES6+)**: Modern ECMAScript features and native APIs
- **CSS3**: Modern styling with responsive design capabilities

**Data Management**:
- **JSON**: Configuration files and data exchange format
- **SQLite**: Local data persistence when database functionality required (optional module)

**Development Standards**:
- **Open web standards and open source tools only**
- **No vendor lock-in or proprietary dependencies**
- **Sustainability and transparency prioritized**
- **Minimal dependencies by default**

### Open Source Library Guidelines

**Approved Library Categories** (when justified by actual need):

**Data Visualization** (optional module):
- ✅ **D3.js**: Industry-standard data visualization library
- ✅ **Chart.js**: Simple chart generation
- ✅ **Plotly.js**: Interactive plotting library

**Testing Frameworks** (optional module):
- ✅ **Jest**: JavaScript testing framework with comprehensive coverage
- ✅ **Cypress**: End-to-end testing for web applications
- ✅ **Pytest**: Python testing framework

**Utility Libraries** (use sparingly):
- ✅ **Lodash**: JavaScript utility functions (only if needed)
- ✅ **date-fns**: Modern date manipulation (only if needed)

**Database & Storage** (optional module):
- ✅ **SQLite**: Embedded relational database
- ✅ **better-sqlite3**: SQLite wrapper for Node.js

**Backend Frameworks** (optional module):
- ✅ **Flask**: Python web framework
- ✅ **Express.js**: Node.js web framework

**Rationale**:
- Open source libraries with active communities
- Well-documented, industry-standard tools
- No proprietary dependencies or vendor lock-in
- Sustainable long-term choices
- **Added only when justified** - start minimal

### Prohibited Technologies

**Restrictions**:
- ❌ **Proprietary/closed-source frameworks or tools**
- ❌ **Platform-locked technologies** (vendor-specific APIs)
- ❌ **Subscription-based tools** for core functionality
- ❌ **Technologies requiring vendor lock-in**
- ❌ **Frameworks with unclear licensing**

### Technology Decision Framework

**Evaluation Criteria for New Tools**:

1. **Open Source License**: Must use OSI-approved open source license
2. **Active Maintenance**: Regular updates and community support
3. **Documentation Quality**: Comprehensive documentation and examples
4. **Security Track Record**: No major unresolved security issues
5. **Community Adoption**: Widely used and supported by development community
6. **Standards Compliance**: Works with open web standards
7. **Exit Strategy**: Can be replaced without major refactoring

**Decision Process**:
- **Research**: Evaluate tool against criteria above
- **Document**: Record evaluation rationale in project documentation
- **Test**: Proof of concept implementation
- **Review**: Team review of implementation and fit
- **Document Decision**: Add to technology choices documentation

## 🏗️ Technology Stack and Scope Policy

### Approved Technology Tiers

| Tier | Technology | When to use |
|------|------------|-------------|
| System glue | Shell (bash) | Automation, one-off ops, service wrappers |
| System tools | Python | Where shell hits its limits |
| UI | HTML / CSS / JS | All interfaces, no exceptions |
| Web APIs | Crypto, Storage, Fetch, Notifications | Prefer native browser APIs over JS libraries |
| Structured data | JSON | Config, inter-tool communication, small datasets |
| Local persistence | SQLite | When JSON hits its limits; PWA persistence via SQLite Wasm |
| Exit ramp | WebAssembly | Graduating hot Python/Rust modules into the PWA |

### Stack Governance Rules

1. **PoC/MVP constraint**: Start at the lowest applicable tier. Do not introduce a higher tier until the lower tier is demonstrably insufficient.
2. **Flat stack preference**: Fewer layers are better. A shell script that calls Python is better than a Node.js server that calls Python that calls shell.
3. **Adding to the stack requires a DSM ticket**: Any new language, runtime, or framework not listed above must be proposed via a ticket before use.
4. **Evaluation trigger**: If a module is being rewritten for the third time due to performance or capability limits, that is the signal to evaluate the next tier — not before.
5. **Rust grandfathered**: Rust is permitted without a ticket for systems-level work where performance demands it. Go requires a ticket before use — rationale must include why Python or Shell is insufficient.

### Infrastructure Stack

| Concern | Decision | Rationale |
|---------|----------|-----------|
| Web server | Lighttpd | Already deployed on ToBo; lightweight, no dependencies |
| VPN / remote access | WireGuard | Open source, kernel-backed, no subscription |
| Inter-service communication | WireGuard | Encrypted channel across trust boundaries; replaces ad-hoc tunnelling |
| Key / secrets management | CLI-accessible password manager | Interface requirement: CLI access, no GUI dependency, secrets retrieved at runtime. Approved: **BitWarden CLI** (cloud-backed), **KeePassXC CLI** (local `.kdbx`, no account). Tool is swappable; interface contract is not. |

**Infrastructure governance**: Changes to infrastructure stack decisions (above) require a DSM ticket. The rationale column is binding — any replacement must meet the same criteria or better.

## 📱 PWA-First Architecture

### Core Concept

**PoC/MVP projects start as minimal Progressive Web Apps**:
- Core functionality in vanilla HTML/CSS/JavaScript
- Progressive enhancement from basic to advanced features
- No heavy dependencies unless absolutely necessary
- Add modules only when actual need is demonstrated

### Minimal PWA Structure (PoC Level)

```
your-project/
├── index.html                # Application entry point
├── manifest.json             # PWA manifest (installability)
├── sw-v1.js                  # Service worker (offline capability)
├── app-v1.js                 # Core application logic
├── styles-v1.css             # Application styles
└── config-v1.json            # Configuration (module enablement)
```

**This is a complete PoC/MVP** - no other files required to start.

### PWA Requirements

**Manifest (manifest.json)**:
```json
{
  "name": "Your Project Name",
  "short_name": "Project",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#000000",
  "icons": [
    {
      "src": "icon-192.png",
      "sizes": "192x192",
      "type": "image/png"
    }
  ]
}
```

**Service Worker (sw-v1.js)**:
```javascript
/**
 * DCMI Metadata:
 *   identifier: CORE-SW-001
 *   version: 1.0.0
 *   conformsTo: Development Standards v5.5.0
 * 
 * CHANGELOG:
 * v1.0.0 (2026-02-06): Initial service worker
 */

const CACHE_NAME = 'app-cache-v1';
const urlsToCache = [
  '/',
  '/index.html',
  '/app-v1.js',
  '/styles-v1.css'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
  );
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => response || fetch(event.request))
  );
});
```

**Core Application (app-v1.js)**:
```javascript
/**
 * DCMI Metadata:
 *   identifier: CORE-APP-001
 *   version: 1.0.0
 *   conformsTo: Development Standards v5.5.0
 * 
 * CHANGELOG:
 * v1.0.0 (2026-02-06): Initial application with module loading
 */

// Register service worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw-v1.js');
}

// Load configuration and initialize modules
async function init() {
  const config = await fetch('/config-v1.json').then(r => r.json());
  
  // Load enabled modules
  for (const [module, settings] of Object.entries(config.modules)) {
    if (settings.enabled) {
      await loadModule(module);
    }
  }
  
  // Initialize core application
  console.log('Application initialized');
}

async function loadModule(moduleName) {
  try {
    const module = await import(`/modules/${moduleName}/index.js`);
    module.init();
    console.log(`Module loaded: ${moduleName}`);
  } catch (error) {
    console.error(`Failed to load module: ${moduleName}`, error);
  }
}

// Start application
init();
```

### Configuration (config-v1.json)

```json
{
  "modules": {
    "payments": {
      "enabled": false,
      "config": {}
    },
    "visualization": {
      "enabled": false,
      "config": {}
    },
    "database": {
      "enabled": false,
      "config": {}
    },
    "testing": {
      "enabled": false,
      "config": {}
    }
  }
}
```

### Rationale

**Why PWA-First**:
- **Installable**: Users can install without app store
- **Offline Capable**: Works without network connection
- **Progressive**: Starts simple, adds features as needed
- **Open Standards**: No vendor lock-in
- **Lightweight**: Minimal overhead for PoC/MVP

**Why Minimal Structure**:
- **Fast Development**: Get to working prototype quickly
- **Low Overhead**: Don't pay for features you don't use
- **Clear Dependencies**: Explicit about what's needed
- **Easy Understanding**: New developers see core immediately

## 🧩 Modular Plugin System

### Core Concept

**Optional functionality lives in separate modules** that can be:
- Enabled/disabled via configuration
- Added when actual need is demonstrated
- Developed and tested independently
- Removed without affecting core application

### Module Structure

```
modules/
├── payments/
│   ├── index.js                          # Module entry point
│   ├── MODULE-PAYMENTS-001-v1.0.0.js     # Main implementation
│   ├── config-schema.json                # Configuration options
│   └── README.md                         # Module documentation
├── visualization/
│   ├── index.js
│   ├── MODULE-VIZ-001-v1.0.0.js
│   ├── config-schema.json
│   └── README.md
├── database/
│   ├── index.js
│   ├── MODULE-DB-001-v1.0.0.js
│   ├── config-schema.json
│   └── README.md
└── testing/
    ├── index.js
    ├── MODULE-TEST-001-v1.0.0.js
    ├── config-schema.json
    └── README.md
```

### Module Catalog

**Available Modules**:

**Payments Module**:
- Payment processing integration
- Invoice generation
- Transaction logging
- Only load when payment functionality needed

**Visualization Module**:
- D3.js integration
- Chart.js for simple charts
- Custom visualizations
- Only load when data visualization needed

**Database Module**:
- SQLite integration
- Query builder
- Migration system
- Only load when persistent storage needed

**Testing Module**:
- Jest configuration
- Test utilities
- Coverage reporting
- Only load in development/testing environments

**Admin Module**:
- Admin interface components
- User management
- System configuration
- Only load in staging/production

### Module Template

**Standard Module Structure (index.js)**:
```javascript
/**
 * Module Name
 * 
 * DCMI Metadata:
 *   identifier: MODULE-{NAME}-001
 *   version: 1.0.0
 *   conformsTo: Development Standards v5.5.0
 * 
 * CHANGELOG:
 * v1.0.0 (2026-02-06): Initial module version
 */

export async function init(config = {}) {
  console.log('Module initializing:', config);
  
  // Module initialization logic
  
  return {
    // Module API
    start: () => { /* ... */ },
    stop: () => { /* ... */ },
    configure: (newConfig) => { /* ... */ }
  };
}

export const metadata = {
  name: 'Module Name',
  version: '1.0.0',
  dependencies: [],
  requiredConfig: []
};
```

### Module Loading

**Dynamic Import (app-v1.js)**:
```javascript
async function loadModule(moduleName) {
  try {
    // Import module dynamically
    const module = await import(`/modules/${moduleName}/index.js`);
    
    // Get module configuration
    const config = globalConfig.modules[moduleName].config;
    
    // Initialize module with config
    const api = await module.init(config);
    
    // Store module API for later use
    loadedModules[moduleName] = api;
    
    console.log(`Module loaded: ${moduleName}`);
  } catch (error) {
    console.error(`Failed to load module: ${moduleName}`, error);
  }
}
```

### Configuration-Driven Loading

**Enable/Disable Modules (config-v1.json)**:
```json
{
  "modules": {
    "visualization": {
      "enabled": true,
      "config": {
        "library": "d3",
        "theme": "dark"
      }
    },
    "payments": {
      "enabled": false,
      "config": {}
    }
  }
}
```

### Rationale

**Why Modular Architecture**:
- **PoC/MVP Friendly**: Start with core, add features incrementally
- **No Bloat**: Don't load unused code
- **Independent Development**: Modules can evolve separately
- **Easy Testing**: Test modules in isolation
- **Clear Dependencies**: Explicit about what each module needs
- **Reusable**: Build catalog of proven modules

**When to Create Module**:
- Functionality is optional (not core requirement)
- Feature has external dependencies
- Functionality used only in specific environments
- Feature can be developed/tested independently

**When NOT to Create Module**:
- Core application functionality
- Tightly coupled to main application logic
- No configuration needed
- Used in every deployment

## 📊 DCMI Metadata Standards

### Required DCMI Fields

**Dublin Core Terms (dcterms)**:
- **identifier**: Unique document identifier (e.g., `"DOC-STANDARD-001"`)
- **title**: Full document title with version
- **creator**: Author with email (`"Patrick Boake <patrick@boake.ca>"`)
- **created**: ISO 8601 creation timestamp
- **modified**: ISO 8601 last modified timestamp
- **type**: Document type category
- **format**: File format (e.g., `"markdown"`, `"javascript"`)
- **description**: Brief summary of document purpose and contents
- **subject**: Comma-separated keywords for searchability
- **coverage**: Scope and domain of the document
- **conformsTo**: Standards this document follows

**Development Metadata (dev)**:
- **confidence**: Confidence level (0-5 scale, 0/5 to 5/5)
- **status**: Current status (`"draft"`, `"testing"`, `"production"`)
- **reviewRequired**: Boolean flag for peer review needs
- **environment**: Target environment level (0-3: mock, development, staging, production)

**Optional Fields**:
- **version**: Full semantic version number (e.g., `"5.5.0"`)
- **tableOfContents**: Array of major section titles with markdown anchor links

### DCMI Metadata Example

```yaml
dcterms:
  identifier: "CORE-LOGGER-001"
  title: "Core Logging Infrastructure v1.2.1"
  creator: "Patrick Boake <patrick@boake.ca>"
  created: "2025-09-17T00:00:00Z"
  modified: "2026-02-06T20:15:00Z"
  version: "1.2.1"
  type: "utility-module"
  format: "javascript"
  description: "Centralized logging system with operational timestamp formatting and multi-level severity support"
  subject: "logging, debugging, monitoring, timestamps"
  coverage: "application-logging, error-tracking"
  conformsTo: "Development Standards v5.5.0"
  tableOfContents:
    - "[Logger Initialization](#logger-initialization)"
    - "[Logging Methods](#logging-methods)"
    - "[Timestamp Formatting](#timestamp-formatting)"
    - "[Configuration Options](#configuration-options)"
    - "[Usage Examples](#usage-examples)"

dev:
  confidence: "5/5"
  status: "production"
  reviewRequired: false
  environment: "production"
```

## 📦 Semantic Versioning for Software Components

### Requirement

**REQUIREMENT**: All software components (JavaScript, Python, code files) MUST use semantic versioning.

**Format**: `MAJOR.MINOR.PATCH` where:
- **MAJOR**: Breaking changes, incompatible API changes (increment resets MINOR and PATCH to 0)
- **MINOR**: New features, backward compatible (increment resets PATCH to 0)
- **PATCH**: Bug fixes, backward compatible

### Version Increment Policy

**CRITICAL RULE**: Never edit an existing versioned file in place. Not for a MAJOR change, not for a patch, no exceptions beyond the one named below. Every version bump — patch, minor, or MAJOR — creates a new file with the new full semantic version in its name; the old file is removed with `git rm` in the same commit.

**This is a hard rule, re-affirmed after a real failure, not a style preference.** A v5.11.0 revision of this section tried allowing in-place edits for minor/patch changes (filename carrying MAJOR version only), on the reasoning that full-semver-per-file was pure citation churn. Within the same working session that change was made, it was directly responsible for an editor (human or AI) modifying an already-committed, already-published file's content in place — twice — because nothing about the workflow forced a new file to exist before an edit happened. Reverted in v5.13.0. See that version's changelog entry for the full incident. The actual overhead problem that motivated v5.11.0 (deploy manifests needing a manual edit on every version bump) is solved below instead, by a mechanism that doesn't require removing this safety property.

1. Create the new version as a new file with the new full semantic version in its name (`CORE-LOGGER-001-v1.0.1.js`, not `-v1.js`), copying whatever is relevant from the old version.
2. Remove the old version with `git rm`.
3. Commit both in one commit, referencing the ticket.

**Git is the archive.** Old versions are never kept in the working tree; they're recovered from git history (`git log`, `git show <commit>:<path>`).

**Why the new-file-per-version rule itself is load-bearing, not just an audit-trail nicety**: creating a new file is what makes "which file do I edit" mechanical rather than a judgment call. An editor — AI or human — cannot accidentally edit a retired version's content if editing it requires first explicitly creating the file that doesn't yet exist. Removing that forcing function (as v5.11.0 did) removes the actual protection, not just the paper trail.

**Why (the rest)**:
- **Audit Trail**: Every version change is a commit tied to a ticket
- **Easy Rollback**: Any previous version recoverable from git history
- **Clean Working Tree**: Only the current version of each file is present
- **Mistake Recovery**: Bad versions don't overwrite good ones; both exist in history

**Good Practice**:
```bash
# Bug fix: new file, old one removed in the same commit
cp CORE-LOGGER-001-v1.0.0.js CORE-LOGGER-001-v1.0.1.js   # then edit the new file
git rm CORE-LOGGER-001-v1.0.0.js
git add CORE-LOGGER-001-v1.0.1.js
git commit -m "CORE-LOGGER-001 v1.0.1: fix error handling (#12)"

# Recover an old version
git show <commit>:path/to/CORE-LOGGER-001-v1.0.0.js
```

**Bad Practice**:
```bash
❌ Edit CORE-LOGGER-001-v1.0.0.js in place, for any reason, including "it's just a patch"
❌ Overwrite existing version file
❌ Reuse version numbers
❌ Keep old version files in the working tree
```

**Exception**: Documentation updates (typo fixes, clarifications) within same version MAY update in place if:
- Change is non-substantive (typos, formatting)
- DCMI modified timestamp is updated
- Change is documented in internal changelog

### File Naming Integration

**Filename carries the full semantic version, matching Version Increment Policy above** — there is no separate MAJOR-only naming scheme; a v5.11.0 revision introduced exactly that and it directly contradicted this section's own long-standing guidance (see that version's changelog, and Version Increment Policy above). Reverted in v5.13.0.

```
CORE-LOGGER-001-v1.0.0.js
CORE-LOGGER-001-v1.0.1.js   (new file, patch bump)
CORE-LOGGER-001-v1.1.0.js   (new file, minor bump)
CORE-LOGGER-001-v2.0.0.js   (new file, MAJOR bump)
```

**DCMI Metadata also includes the full semantic version** (redundant with the filename by design — the DCMI header is machine-readable metadata independent of what the file happens to be named):
```yaml
dcterms:
  identifier: "CORE-LOGGER-001"
  title: "Core Logging Infrastructure"
  version: "1.2.1"  # Full semantic version MAJOR.MINOR.PATCH
  conformsTo: "Development Standards v5.5.0"
```

### Avoiding Deploy-Manifest Churn Without Editing In Place

**Problem this solves**: if every version bump creates a new filename (above), anything that references a component by its exact versioned filename — a deploy script's symlink target, an import path, a systemd unit's `ExecStart=` — needs a matching edit on every single bump. That real overhead (`psi-tool-suite#22`) is what v5.11.0 tried to fix by changing the versioning rule itself. Don't do that; fix the reference instead.

**Requirement**: anything that needs to reference "whichever version of this component is current" — a deploy manifest, a systemd unit, another script — references a stable, unversioned name (a symlink, or a config value holding a path), not the exact versioned filename directly. One thing updates the stable reference when a new version is created; nothing else needs to change.

**Pattern already in use and proven** (`night-manager`'s own `CONFIG-NIGHT-MANAGER-001-current.json` -> `CONFIG-NIGHT-MANAGER-001-v1.19.0.json`, repointed with one `ln -sf` per version): a symlink with a stable name is updated to point at the new versioned file; every consumer reads the stable name and is never touched again.

```bash
# One file, updated once per version bump:
ln -sf CORE-LOGGER-001-v1.0.1.js CORE-LOGGER-001-current.js

# Every consumer references the stable name, forever:
source CORE-LOGGER-001-current.js
```

This keeps the full new-file-per-version discipline (and its safety property) intact while giving deploy infrastructure the same "update one thing, not N things" property v5.11.0 was reaching for by the wrong route.

### Non-Software Files

**Documentation and configuration files**: May use simple versioning (1, 2, 3) if appropriate, or full semantic versioning if complexity warrants it.

**Examples**:
- `DOC-GUIDE-001-v2.md` (simple version for straightforward doc)
- `DOC-STANDARD-001-v5.5.0.md` (semantic version for complex standard)

### Version Incrementing Examples

**Bug fix only**: `1.0.0` → `1.0.1`
- Fixed error handling in logging function
- Corrected timestamp formatting issue
- Patched memory leak in cleanup routine

**New feature (backward compatible)**: `1.0.1` → `1.1.0`
- Added new log level (trace)
- Implemented file rotation feature
- Added configuration validation

**Breaking change**: `1.1.0` → `2.0.0`
- Changed function signature (requires caller updates)
- Removed deprecated methods
- Restructured configuration format

### When to Increment

**PATCH (x.x.PATCH)**:
- Bug fixes that don't affect API
- Documentation corrections
- Internal refactoring with no external impact
- Performance improvements
- Security patches

**MINOR (x.MINOR.x)**:
- New functionality added
- New optional parameters
- Deprecation warnings added (but functionality still works)
- Significant internal improvements

**MAJOR (MAJOR.x.x)**:
- Incompatible API changes
- Removed functionality
- Changed behavior that breaks existing usage
- Renamed functions/classes/modules
- Changed required parameters

### Rationale

**Why Semantic Versioning**:
- **Clear Communication**: Users immediately understand impact of updates
- **Risk Management**: Major version changes signal review needed
- **Dependency Management**: Tools can automatically handle compatible updates
- **Industry Standard**: Aligns with npm, pip, and all modern package managers
- **AI-Friendly**: Clear versioning helps AI assistants understand compatibility

**Why MAJOR in Filename**:
- **Simplicity**: Reduces filename churn for minor/patch updates
- **Clarity**: Clear when breaking changes occur (new file)
- **Git-Friendly**: Major changes create new tracked files

**Why New File + `git rm`**:
- **Audit Trail**: Complete version history preserved in git
- **Rollback**: Easy recovery from git history if new version has problems
- **Debugging**: `git diff` between versions isolates changes
- **Confidence**: Know exactly what changed, when, and under which ticket

## 📋 Enhanced File Naming Standards

### DCMI-Integrated Naming Convention

**REQUIREMENT**: All files must follow DCMI-compliant naming pattern with specific formatting rules.

**Pattern**: `{CATEGORY}-{PURPOSE}-{SEQUENCE}-v{MAJOR}.{MINOR}.{PATCH}.{EXTENSION}`

**Formatting Rules**:
1. **DCMI Identifier**: Descriptive name using UPPERCASE with hyphens
2. **Version Separator**: Single hyphen before version (`-v`)
3. **Version Format**: Dots between version numbers (`v5.5.0` not `v5_5_0`)
4. **Element Separator**: Hyphens/dashes only (no underscores - they can disappear in some interfaces)
5. **Extension**: Standard file extension (`.py`, `.js`, `.md`, `.json`, etc.)

### Naming Components

**DCMI Identifier Structure**:
```
{CATEGORY}-{PURPOSE}-{SEQUENCE}

CATEGORY:  DOC | COMP | DATA | UTIL | ADMIN | CORE | VIZ | IDENTITY | AUTH | API | TEST | MODULE
PURPOSE:   Descriptive name (e.g., STANDARD, AUTH, LOGGER, DASHBOARD, PAYMENTS)
SEQUENCE:  001, 002, 003... (zero-padded to 3 digits)
```

### Examples

**Correct (v5.5.0 compliant)**:
```bash
DOC-STANDARD-001-v5.5.0.md          # This standard document
COMP-AUTH-001-v1.0.0.js             # Authentication component
DATA-CONFIG-001-v2.1.0.json         # Configuration data
UTIL-CHECKSUM-001-v1.0.0.js         # Checksum utility
ADMIN-INTERFACE-001-v3.0.0.js       # Admin interface
CORE-LOGGER-001-v2.0.0.js           # Core logging system
VIZ-DASHBOARD-001-v1.5.0.js         # D3.js visualization
MODULE-PAYMENTS-001-v1.0.0.js       # Payments module
MODULE-VIZ-001-v1.0.0.js            # Visualization module
API-ROUTES-001-v1.0.0.js            # API route definitions
TEST-INTEGRATION-001-v1.0.0.py      # Integration test suite
```

**Incorrect (old patterns)**:
```bash
❌ Development_Standards_v5_5_0.md     # Uses underscores
❌ comp_auth_001-v1_0_0.js             # Lowercase, underscores in version
❌ COMP-AUTH-001-v1-0-0.js             # Hyphens in version instead of dots
❌ doc-standard-001-v5.5.0.md          # Lowercase identifier
```

### Category Prefixes

**DOC** - Documentation:
```
DOC-STANDARD-001-v5.5.0.md
DOC-GUIDE-001-v1.0.0.md
DOC-API-001-v2.0.0.md
```

**COMP** - Components:
```
COMP-AUTH-001-v1.0.0.js
COMP-NAVBAR-001-v2.1.0.js
COMP-MODAL-001-v1.0.0.js
```

**DATA** - Data/Configuration:
```
DATA-CONFIG-001-v1.0.0.json
DATA-SCHEMA-001-v2.0.0.json
```

**CORE** - Core Systems:
```
CORE-LOGGER-001-v2.0.0.js
CORE-APP-001-v1.0.0.js
CORE-SW-001-v1.0.0.js
```

**MODULE** - Optional Modules:
```
MODULE-PAYMENTS-001-v1.0.0.js
MODULE-VIZ-001-v1.0.0.js
MODULE-DB-001-v1.0.0.js
MODULE-TEST-001-v1.0.0.js
```

**TEST** - Test Files:
```
TEST-INTEGRATION-001-v1.0.0.py
TEST-UNIT-AUTH-001-v1.0.0.py
TEST-E2E-001-v1.0.0.js
```

### Rationale

**Why Hyphens (not underscores)**:
- Underscores can be invisible in some interfaces
- Hyphens are consistently visible across all platforms
- Better accessibility and readability

**Why Dots in Versions**:
- Standard semantic versioning uses dots (SemVer: `v1.2.3`)
- Industry convention across all major languages
- Clear hierarchy: major.minor.patch

**Why DCMI-Compliant Names**:
- **All names become data**: Structured, parseable, queryable
- **Unique identifiers**: No naming conflicts
- **Version tracking**: Complete history embedded in filename
- **Automated processing**: Scripts can parse and validate names

## 📝 Document Changelog Requirement

### Requirement

**REQUIREMENT**: All documentation files MUST include an internal changelog section.

**Location**: Add at end of document before any appendices

### Format

**Markdown Documentation**:
```markdown
## Document Changelog

**v1.0.0 (2026-02-06):** Initial version  
**v1.0.1 (2026-02-07):** Fixed terminology in section 3, added example to section 5  
**v1.1.0 (2026-02-10):** Added new section on XYZ, reorganized ABC content  
**v2.0.0 (2026-02-15):** Complete restructure, breaking changes to format
```

**Code Files** (JavaScript, Python, etc.):
```javascript
/**
 * CHANGELOG:
 * v1.0.0 (2026-02-04): Initial version
 * v1.0.1 (2026-02-05): Fixed bug in error handling
 * v1.1.0 (2026-02-08): Added new logging level support
 * v2.0.0 (2026-02-12): Changed API signature (breaking)
 */
```

### Changelog Entry Guidelines

**What to Include**:
- Version number (semantic versioning)
- Date of change (YYYY-MM-DD format)
- Brief description of changes (one line or bullet list)
- Breaking change indicators for major versions

**Good Changelog Entries**:
```markdown
**v1.2.3 (2026-02-06):**
- Fixed timestamp formatting in operational logs
- Corrected DCMI metadata example in section 4
- Updated semantic versioning guidance

**v2.0.0 (2026-02-10):** [BREAKING]
- Changed file naming convention (dots in versions)
- Removed deprecated logging formats
- Restructured module organization section
```

### Rationale

**Why Internal Changelogs**:
- **No External Files**: No `CHANGELOG.md` bloat in project root
- **Change History Travels**: Document and its history stay together
- **Solo Developer Friendly**: Track evolution without overhead
- **Automatic Audit Trail**: Combined with version increment policy

### Config File Value Traceability

**Requirement**: Configuration files holding independently-tunable values (timeouts, thresholds, task definitions, etc.) MUST make each value's origin traceable to the ticket where it was decided — not just a top-level changelog of recent changes.

**Format, for JSON/data config files (no native comment support)**: add a `ticket` field directly inside the same object as the value(s) it justifies:

```json
{ "name": "av-scan", "ticket": "#171", "command": "...", "timeout_seed_secs": 18000 }
```

For formats that support comments (YAML, TOML, JSON5, shell/Python config), an inline comment citing the ticket is acceptable instead:

```yaml
# ticket: #171 -- av-scan no longer runs freshclam, see ticket for full rationale
av_scan_timeout_secs: 18000
```

**Relationship to the Document Changelog Requirement**: extends it, doesn't replace it. The top-level changelog still records *what* changed, briefly; the per-value ticket reference is where the *why* actually lives, recoverable without git archaeology.

**Clarification**: JSON and other structured data config files are explicitly covered by the "Code Files (JavaScript, Python, etc.)" changelog rule above — that list isn't exhaustive; it applies to any machine-readable config file under version control.

**Rationale**: A real incident (`linux-sysadmin#171`, `#173`) required reconstructing *why* several config values were what they were via `git log -p` across multiple old commits, because nothing in the file pointed at the decision. A structured per-value reference closes that gap at negligible cost, without needing prose inside a format that can't hold it.

### No Hardcoded Mutable Values

**Requirement**: Any value that could reasonably change — a path, a username, an exclude list, a threshold, a list of known/special-cased names — MUST live in a config file, not as a literal inside a script or program. If it can change, it isn't code, it's data; code should not need editing to change it.

**Not limited to personal/user-specific values** (those are the common case, but not the only one): a hardcoded list of "things to treat specially" is the same problem even with no username or path in it anywhere.

**Bad**:
```bash
EXCLUDE_PATTERN='^psi-|^wake-backup\.timer$|^night-manager-backstop\.timer$'
KNOWN_SERVICES="logrotate.service"
```

**Good**: the same two lists, read from the project's own config file at runtime:
```bash
EXCLUDE_PATTERN=$(jq -r '.timer_audit.exclude_patterns | join("|")' "$CONFIG_FILE")
KNOWN_SERVICES=$(jq -r '.timer_audit.known_pre_step_services[]' "$CONFIG_FILE")
```

**Rationale**: Repeated, direct feedback, not a single incident — this exact mistake recurred within a single session (`night-manager#16`) in a script written specifically to catch configuration drift, immediately after a related discussion about hardcoded personal paths (`night-manager#12`). The assumption that this is "obvious common sense" that doesn't need writing down did not hold up against it actually recurring. Same precedent as **Config File Value Traceability** above: a rule earns a place here once common sense has demonstrably failed to prevent the mistake, not before.

## 📑 Table of Contents in DCMI Headers

### Requirement

**REQUIREMENT**: DCMI metadata headers SHOULD include a `tableOfContents` field with markdown anchor links for documents with multiple sections.

### Format

```yaml
tableOfContents:
  - "[Section 1 Name](#section-1-name)"
  - "[Section 2 Name](#section-2-name)"
  - "[Section 3 Name](#section-3-name)"
```

**Markdown Anchor Format**: Lowercase, spaces become hyphens, special characters removed

**Examples**:
- "Document Information" → `#document-information`
- "PWA-First Architecture" → `#pwa-first-architecture`
- "Open Technology Stack Requirements" → `#open-technology-stack-requirements`

### When to Include

**Include for**:
- Documents > 500 lines or 5 major sections
- Complex technical documents requiring navigation
- Living documents frequently referenced
- Standards documents like this one

**Omit for**:
- Simple single-topic documents
- Code files (use code structure instead)
- Very short documents (< 200 lines)

### Benefits

**Navigation**:
- Click links in ToC to jump to sections
- Especially useful in long documents
- Better than searching for section names

**Maintenance**:
- Quick overview of document structure
- Identifies sprawling documents that may need splitting
- Helps maintain consistent organization

## 🧩 Code Modularity Principles

### Why Modularity Matters

**Development Efficiency**:
- Focused work reduces cognitive load
- Parallel development possible
- Easier testing and debugging
- Clear separation of concerns

**Long-term Maintainability**:
- Clear dependencies
- Independent refactoring
- Quick knowledge transfer
- Reduced technical debt

### Core Principles

**Single Responsibility Principle (SRP)**:
- Each module does one thing well
- Purpose describable in single sentence
- File name reflects single purpose
- Changes to one responsibility don't cascade

**High Cohesion, Low Coupling**:
- Related functionality grouped together
- Minimal dependencies between modules
- Clear interfaces
- Information hiding

### When to Split a Module

- Multiple distinct responsibilities
- Difficulty describing in one sentence
- Complex unrelated test setup
- Changes cause unrelated test failures
- Different parts change at different rates

### When NOT to Split

- Single coherent responsibility (even if long)
- Split would create artificial boundaries
- Split would increase coupling
- Functionality is inherently complex but unified

### Module Size

**No Arbitrary Line Limits** - focus on:
- **Reviewability**: Can reviewer understand in reasonable time?
- **Testability**: Can module be tested independently?
- **Cohesion**: Everything related to core purpose?
- **Cognitive Load**: Can developer hold logic in head?

## 🔒 File Integrity Standards

### Requirements (All Levels)

- Generate SHA-256 checksums using standard tools
- Store checksums in separate `.sha256` files
- Verify checksums before deployments
- Include verification in testing pipeline

### Implementation

**Generate Checksums**:
```bash
sha256sum CORE-LOGGER-001-v2.0.0.js > CORE-LOGGER-001-v2.0.0.js.sha256
```

**Verify Checksums**:
```bash
sha256sum -c CORE-LOGGER-001-v2.0.0.js.sha256
```

### Rationale

**External `.sha256` Files**:
- No file modification needed
- Standard tools (native `sha256sum`)
- Version control friendly
- Industry standard approach
- Clear audit trail

## 📊 Operational Logging Standards

### Timestamp Format

**REQUIREMENT**: Operational logs use human-readable timestamp format.

**Format**: `YYYY-MM-DD HH:MM:SS TZ`

**Examples**:
```
2026-02-06 14:23:45 EST
2026-02-06 20:15:00 UTC
```

**Rationale**:
- Operational logs are for human debugging
- Spaces and readable timezone improve scanning
- Distinct from DCMI metadata (ISO 8601 for machines)

### Application Logging System

**6-Level Logging Framework**:
- **TRACE**: Fine-grained debugging (development only)
- **DEBUG**: General debugging information
- **INFO**: Application flow and important events
- **WARN**: Potentially harmful situations
- **ERROR**: Error events that allow application to continue
- **FATAL**: Severe errors that cause application termination

### Logging Implementation

**Smart Directory Management**:
```javascript
// Environment-aware log directory creation
const LOG_DIR = process.env.NODE_ENV === 'production'
  ? '/var/log/app-name'
  : './logs';
```

**JSON Structured Format** (machine-readable, production):
```json
{
  "timestamp": "2026-04-06T15:30:45.123Z",
  "level": "INFO",
  "component": "VIZ-DASHBOARD-001",
  "message": "D3.js visualization rendered successfully",
  "data": {
    "chartType": "line",
    "dataPoints": 150,
    "renderTime": "45ms"
  },
  "environment": "production"
}
```

**Plain Text Format** (human-readable, operational):
```
YYYY-MM-DD HH:MM:SS TZ [LEVEL] message

2026-04-06 14:23:45 EST [INFO] Application started
2026-04-06 14:24:12 EST [WARN] High memory usage: 85%
2026-04-06 14:25:03 EST [ERROR] Database connection failed
```

**Log File Organisation**:
```
logs/
├── app-2026-04-06.log          # Current day application log
├── error-2026-04-06.log        # Current day errors only
├── archive/
│   ├── app-2026-04-05.log      # Previous day logs
│   └── error-2026-04-05.log
└── system/
    ├── startup.log             # Application initialisation
    └── performance.log         # Performance metrics
```

### Environment-Aware Logging Configuration

**Development Configuration**:
```json
{
  "level": "DEBUG",
  "format": "pretty",
  "console": true,
  "files": {
    "enabled": true,
    "maxFiles": 5,
    "maxSize": "10MB"
  }
}
```

**Production Configuration**:
```json
{
  "level": "INFO",
  "format": "json",
  "console": false,
  "files": {
    "enabled": true,
    "maxFiles": 30,
    "maxSize": "100MB"
  },
  "monitoring": {
    "alerts": true,
    "errorThreshold": 10
  }
}
```

### CLI Tool Logging

**REQUIREMENT**: Python CLI tools log to stderr on every exit path using the standard `logging` module.

**Levels**: `DEBUG`, `INFO`, `WARNING`, `ERROR` — no custom levels.

**Output**: stderr only. Stdout is reserved for tool output consumed by callers or piped to other tools.

**Exit path rule**: Every exit path emits exactly one log line describing what the tool ran, what it found, and what it decided. Silent exit is not permitted.

**Format**:
```
YYYY-MM-DD HH:MM:SS [LEVEL] tool-name: message
```

**Example**:
```
2026-06-07 14:23:45 [INFO] dcmi-check: checked 7 components, 0 violations found, exit 0
2026-06-07 14:23:46 [ERROR] dcmi-check: missing DCMI header in src/foo.py, exit 1
```

### Log Line Provenance

**REQUIREMENT**: Every log line identifies the component's version, not just its name.

**Format**: extend `tool-name` to `tool-name vX.Y.Z`:
```
YYYY-MM-DD HH:MM:SS [LEVEL] tool-name vX.Y.Z: message
```

**Example**:
```
2026-11-19 01:00:06 -0500: [NETWORK-READY v1.4.0] ERROR: Network not ready (http://connectivitycheck.gstatic.com/generate_204 -> 000)
```

**Rationale**: A real incident (`night-manager`, 2026-11-19) required reconstructing which version of a component produced a given historical log line via separate git-log/symlink archaeology, because the log line itself only named the component (`[NETWORK-READY]`), not which version was actually deployed at that moment -- the deployed target can and does change over time (a symlink repoint, a version bump) independent of the log file's own history. A bare component name in a log line answers "what ran" but not "which version of it ran," which is exactly the fact needed to know whether a given historical failure is still live or was already fixed by a later version. This applies to the versioned-filename convention this standard's own Version Increment Policy (v5.8.0) already establishes -- the version is already a real, stable identifier every component has; log lines should carry it, not omit it.
```

**Implementation**:
```python
import logging
import sys

logging.basicConfig(
    stream=sys.stderr,
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("tool-name")
```

## ⚙️ Admin Interface Requirements

### Environment Requirements

**Level 0 (Mock)**: No admin interface required  
**Level 1 (Development)**: Basic admin interface recommended  
**Level 2 (Staging)**: Full admin interface required  
**Level 3 (Production)**: Full admin interface with audit logging required

### Core Functionality

**User Management** (Level 2+):
- View/manage user accounts
- Activate/deactivate accounts
- Reset passwords securely
- Audit user activity

**System Configuration** (Level 2+):
- View/modify settings
- Restart services safely
- View system health
- Configuration backup

**Security Management** (Level 3):
- View security logs
- Manage API keys/tokens
- Configure security policies
- Incident response tools

## 📚 Documentation Standards

### Requirements by Environment

**Level 0 (Mock)**:
- README.md with overview
- Goals and limitations
- Basic setup instructions

**Level 1 (Development)**:
- Technical documentation
- API documentation
- Dependency documentation

**Level 2 (Staging)**:
- Operations documentation
- Troubleshooting guides
- Backup/recovery procedures

**Level 3 (Production)**:
- Complete documentation suite
- Disaster recovery procedures
- Security documentation
- Compliance documentation

### Documentation Quality

**All Documentation Must**:
- Include DCMI metadata header
- Include semantic version number
- Include internal changelog section
- Follow file naming conventions
- Use clear, concise language
- Provide practical examples

## 🔐 Security Framework

### Environment Levels

**Level 0 - Mock**:
- Synthetic data only
- Basic input validation
- No authentication required
- File integrity checks recommended

**Level 1 - Development**:
- Synthetic/anonymized data
- Basic authentication
- HTTPS recommended
- File integrity required

**Level 2 - Staging**:
- Production-like data (masked)
- Full authentication/authorization
- HTTPS required
- Complete logging/monitoring
- Security testing

**Level 3 - Production**:
- Live data with full security
- Production authentication
- HTTPS with strong ciphers
- Comprehensive audit logging
- Security monitoring/alerting
- Incident response procedures

### Compliance Standards

**PCI-DSS**: Payment card security  
**FISMA**: Federal information security  
**HIPAA**: Health information protection  
**SOX**: Financial data integrity

## 🔍 Security Scanning Policy

### Primary Gate: Local Scanning

Local scanning runs before any push leaves the machine. It is the primary security gate — not GitLab, not CI/CD. A failed scan blocks the push. The developer fixes the issue locally; it never enters the remote repo.

The enforcement mechanism is a pre-push git hook. Template and installer: NetScr1be/linux-sysadmin#34 (UTIL-SECURITY-GATE-001).

### Approved Scanning Tools

Tools are conditional — only run if the relevant file types exist in the project.

| Tool | Trigger | Checks | Install |
|------|---------|--------|---------|
| `gitleaks` | Always | Secrets in commits (API keys, tokens, private keys) | `apt install gitleaks` |
| `shellcheck` | `*.sh` present | Shell script vulnerabilities and correctness | `apt install shellcheck` |
| `bandit` | `*.py` present | Python security issues | `pip install bandit` |
| `semgrep` | `*.js` present | JS SAST, general static analysis | `pip install semgrep` |
| `pip-audit` | `requirements.txt` present | Python dependency CVEs | `pip install pip-audit` |

### Pass Criteria

| Tool | Pass condition |
|------|---------------|
| `gitleaks` | Zero secrets detected |
| `shellcheck` | Zero errors (warnings permitted with documented rationale) |
| `bandit` | Zero high-severity findings |
| `semgrep` | Zero findings at error severity |
| `pip-audit` | Zero known CVEs in dependencies, or all acknowledged with documented rationale |

A scan that was not run (tool not installed, file type absent) is not a failure. A scan that was skipped deliberately without rationale is a policy violation.

### Secret Management Rule

Secrets must never appear in source files or config files committed to git. This includes:
- API keys and tokens
- WireGuard private keys
- Database credentials
- Passwords of any kind

Secrets are retrieved from a CLI-accessible password manager at runtime (see §Infrastructure Stack). The pre-push gitleaks scan enforces this as a hard gate.

### Secondary Gate: GitLab CI

For public repos, GitLab SAST and Secret Detection run on push as a second layer. This is not a substitute for local scanning — it is a catch layer. For private repos on the free tier, GitLab scanning is unavailable; local scanning is the only gate.

Self-hosted GitLab runner for private repo scanning is a separate workstream.

## 📂 Standard Project Structure

### Minimal PWA PoC Structure

```
your-project/
├── index.html                # Application entry point
├── manifest.json             # PWA manifest
├── sw-v1.js                  # Service worker
├── app-v1.js                 # Core application
├── styles-v1.css             # Styles
├── config-v1.json            # Configuration
└── README.md                 # Project documentation
```

### With Optional Modules

```
your-project/
├── index.html
├── manifest.json
├── sw-v1.js
├── app-v1.js
├── styles-v1.css
├── config-v1.json
├── modules/                  # Optional modules
│   ├── payments/
│   │   ├── index.js
│   │   ├── MODULE-PAYMENTS-001-v1.0.0.js
│   │   └── README.md
│   ├── visualization/
│   │   ├── index.js
│   │   ├── MODULE-VIZ-001-v1.0.0.js
│   │   └── README.md
│   └── database/
│       ├── index.js
│       ├── MODULE-DB-001-v1.0.0.js
│       └── README.md
├── docs/                     # Documentation (Level 0+)
│   ├── DOC-OVERVIEW-001-v1.0.0.md
│   └── DOC-TECH-001-v1.0.0.md
├── tests/                    # Tests (Level 1+)
│   └── TEST-UNIT-001-v1.0.0.js
└── logs/                     # Logs (Level 1+)
    └── app-2026-02-06.log
```

### Full Production Structure

```
your-project/
├── index.html
├── manifest.json
├── sw-v1.js
├── app-v1.js
├── styles-v1.css
├── config-v1.json
├── modules/
│   ├── payments/
│   ├── visualization/
│   ├── database/
│   ├── testing/
│   └── admin/
├── src/
│   ├── components/
│   │   ├── COMP-AUTH-001-v1.0.0.js
│   │   └── COMP-AUTH-001-v1.0.0.js.sha256
│   ├── utils/
│   │   ├── CORE-LOGGER-001-v2.0.0.js
│   │   └── CORE-LOGGER-001-v2.0.0.js.sha256
│   └── config/
│       └── DATA-CONFIG-001-v1.0.0.json
├── docs/
│   ├── DOC-OVERVIEW-001-v1.0.0.md
│   ├── DOC-TECH-001-v1.0.0.md
│   └── DOC-SECURITY-001-v1.0.0.md
├── tests/
│   ├── TEST-UNIT-001-v1.0.0.js
│   └── TEST-INTEGRATION-001-v1.0.0.js
├── logs/
│   ├── app-2026-02-06.log
│   └── archive/
├── node_modules/             # Only if modules require dependencies
└── package.json              # Only if using npm modules
```

## 🔄 Environment Transition Management

### Transition Triggers

**Mock → Development**:
- First real API integration
- Authentication implementation
- File integrity baseline

**Development → Staging**:
- Production-like data integration
- Security review initiation
- Admin interface complete

**Staging → Production**:
- Security audit completion
- Full compliance validation
- Complete documentation

### Transition Checklist

**Moving to Development (Level 1)**:
- ☑ Authentication implemented
- ☑ File integrity working
- ☑ Basic logging in place
- ☑ Technical docs complete

**Moving to Staging (Level 2)**:
- ☑ Full authentication/authorization
- ☑ HTTPS enforced
- ☑ Complete logging/monitoring
- ☑ Admin interface functional
- ☑ Security review completed

**Moving to Production (Level 3)**:
- ☑ Security audit passed
- ☑ Compliance requirements met
- ☑ Disaster recovery tested
- ☑ Monitoring/alerting configured
- ☑ All documentation complete

## 📊 Enhanced Validation and Compliance

### Automated Validation (Environment-Dependent)

**All Environments**:
- File naming convention compliance
- DCMI metadata completeness (with ISO 8601 timestamps)
- Code naming standards compliance
- External file integrity verification (`.sha256` files)
- Admin interface presence
- Technology stack compliance (open source only)

**Development+**:
- Documentation completeness for level
- PII detection accuracy
- Data source validation
- Admin interface functionality
- Logging system implementation
- Approved library usage validation

**Staging+**:
- Security classification verification
- Access control validation
- Privacy compliance checks
- Complete file integrity validation
- Log retention and monitoring
- Performance testing of visualisation components

**Production**:
- Complete audit trail validation
- Incident response readiness
- Full compliance documentation
- Regulatory requirement compliance
- Performance and security monitoring
- Technology licence compliance

## 🎯 Compliance Framework Support

**Supported Frameworks**:
- **NIST SP 800-218**: Software supply chain security (file integrity, documentation)
- **CCCS Medium Profile**: Government security requirements (admin interfaces, logging)
- **PCI-DSS**: Payment card industry security (file integrity, access controls)
- **FISMA**: Federal information security (comprehensive compliance)
- **HIPAA**: Healthcare privacy (data handling, audit trails)
- **SOX**: Financial controls (documentation, change management)
- **ISO 8601**: International timestamp standards

**Implementation Approach**: Use industry-standard tools and practices for maximum compatibility and minimal custom implementation overhead, prioritising open source solutions.

## 🌟 Implementation Excellence

**The Einstein Standard**: *"If you can't explain it simply, you don't understand it well enough."*

**Open Technology Stack**: *"Use open source tools and web standards to maintain transparency, sustainability, and cost control."*

**Code Modularity**: *"Small, focused modules enable AI collaboration, effective review, and long-term maintainability."*

This standard represents a balanced approach to professional software development that scales from exploration to production while maintaining compliance readiness, development velocity, code maintainability, and technology sustainability through open source principles and modular architecture.

---

## Document Changelog

**v5.13.0 (2026-12-13):** [BREAKING] Reverts v5.11.0. That revision let minor/patch changes edit a file in place (filename carrying MAJOR version only), on the theory that full-semver-per-file was pure overhead. Within the same working session the change was made, it directly caused an already-committed, already-published file to be edited in place twice — the new workflow had no structural step that forced a new file to exist before an edit landed, so nothing stopped an edit from landing on the wrong (already-published) target. The new-file-per-version rule turns out to be load-bearing as a safety mechanism, not merely an audit-trail nicety: you cannot edit a file that does not yet exist, so requiring a new file for every version makes "which file do I edit" mechanical instead of a judgment call that can be gotten wrong under time pressure, fatigue, or carelessness — AI or human. Version Increment Policy and File Naming Integration both reverted to the pre-v5.11.0 rule: always a new file, full semantic version in the filename, no MAJOR-only exception, no in-place edits beyond the existing non-substantive-documentation-typo exception. The actual problem v5.11.0 was trying to solve — deploy manifests, symlinks, and imports needing a manual edit on every version bump — is solved instead by a new §Avoiding Deploy-Manifest Churn Without Editing In Place: point a stable symlink or config value at the current versioned file, and have every consumer reference that stable name. One thing updates per version bump either way; the difference is that this way doesn't remove the safety property. §No Hardcoded Mutable Values (v5.12.0) is unrelated to this revert and stands unchanged.

**v5.12.0 (2026-12-13):** Added §No Hardcoded Mutable Values. Any value that could reasonably change — a path, a username, an exclude list, a threshold, a list of special-cased names — belongs in config, not as a literal in a script; not limited to personal/path values specifically. Justified by the same bar as §Config File Value Traceability (a real incident, not a hypothetical): the mistake recurred within a single session (`night-manager#16`), in a script written specifically to catch configuration drift, immediately after being directly discussed in the context of a related ticket (`night-manager#12`). The assumption that this was "obvious common sense" not worth writing down did not survive contact with it actually recurring.

**v5.11.0 (2026-12-13):** [BREAKING] Resolved a real self-contradiction between §Version Increment Policy and §File Naming Integration: the former's own worked example put full semantic version in the filename (new file per patch), directly contradicting the latter's explicit "MAJOR version only in filename" rule. Found via real friction in two active projects (`psi-tool-suite`, `night-manager`), both of which had been creating a new file and updating a deploy-script symlink/manifest entry for every single minor/patch bump — real, avoidable overhead this document never actually specified that way. §Version Increment Policy rewritten to match §File Naming Integration: edit in place within a MAJOR version (bump the DCMI `version:` field and changelog only), create a new file and `git rm` the old one only on a MAJOR/breaking version.

**v5.8.0 (2026-10-18):** Revised §Version Increment Policy. Git is the archive: existing versioned files are never edited; a new version is created as a new file (copying what is relevant) and the old version is removed with `git rm` in the same commit, referencing the ticket. Old versions are no longer kept in the working tree. Updated Overview, Core Philosophy and rationale to match. File naming and DCMI conventions unchanged.

**v5.7.2 (2026-04-06):** Added §Security Scanning Policy. Local scanning defined as primary gate (pre-push hook) with approved tools: gitleaks (always), shellcheck (shell projects), bandit (Python), semgrep (JS), pip-audit (Python deps). Tools are conditional on file types present. Pass criteria defined per tool. Secret management rule formalised: no secrets in source, retrieved from CLI-accessible password manager at runtime. GitLab CI documented as secondary layer with public-repo caveat. Implementation: NetScr1be/linux-sysadmin#34.

**v5.7.1 (2026-04-06):** Amended §Infrastructure Stack key management entry. Changed "BitWarden CLI" to "CLI-accessible password manager". Approved implementations: BitWarden CLI (cloud-backed) and KeePassXC CLI (local .kdbx, no account required). The interface contract (CLI access, no GUI dependency, runtime secret retrieval) is the standard — the backing tool is swappable.

**v5.7.0 (2026-04-06):** Added Technology Stack and Scope Policy section. Codifies approved technology tiers (Shell→Python→HTML/CSS/JS→Web APIs→JSON→SQLite→WebAssembly exit ramp), five stack governance rules (PoC/MVP constraint, flat stack preference, ticket-gated additions, evaluation trigger, Rust grandfathered/Go requires ticket), and infrastructure stack decisions (Lighttpd, WireGuard for VPN and inter-service, BitWarden CLI). Infrastructure rationale is binding; replacements must meet same criteria or better.

**v5.6.0 (2026-04-06):** Restored five sections silently dropped during v5.4.0 editing: Tiered Standards Architecture (Level 0-3 framework), Comprehensive Logging Standards (implementation detail including JSON format, directory organisation, environment-aware config), Enhanced Validation and Compliance (environment-dependent QA gates), Compliance Framework Support (NIST, CCCS, PCI-DSS, FISMA, HIPAA, SOX), Implementation Excellence (closing principles). Restored Prohibited Technologies and Technology Decision Framework to Open Technology Stack. Merged v5.4.0/v5.5.0 timestamp format addition into restored logging section rather than replacing it.

**v5.5.0 (2026-02-06):** Added PWA-first architecture with minimal PoC/MVP structure, modular plugin system for optional functionality, version increment policy (never update in place - automatic audit trail), formatted overview with bullets/whitespace, table of contents with markdown anchor links for navigation

**v5.4.0 (2026-02-06):** [BREAKING] Added semantic versioning requirements for software components, document changelog requirement, table of contents in DCMI headers, corrected file naming conventions (dots in versions, hyphens as separators), operational logging timestamp format, and code modularity principles

**v5.3.2 (2025-11-07):** [BREAKING] Corrected file naming conventions to use dots in version numbers and hyphens as separators

**v5.3.1 (2025-11-07):** Removed arbitrary line count limits from code modularity guidelines, focused on single responsibility principles

**v5.3.0 (2026-01-14):** Added operational logging timestamp standard distinct from DCMI metadata (human-readable format for troubleshooting)

**v5.2.0 (2025-09-24):** Restored open technology stack requirements, corrected arbitrary omission from earlier versions

**v5.1.1 (2025-09-24):** Fixed file integrity with external `.sha256` files approach

**v5.1.0 (2025-09-23):** Added comprehensive logging standards, expanded compliance frameworks

**v5.0.0 (2025-09-22):** Added file integrity, admin interface, documentation standards, ISO 8601 timestamps

**v4.0.0 (2025-09-21):** [BREAKING] Added mandatory code naming standards for all compliance levels

**v3.1.0 (2025-07-24):** Environment-aware security, PWA template integration

**v3.0.0 (2025-07-24):** [BREAKING] Tiered architecture, DCMI metadata, confidence tracking

**v2.1.0 (2025):** Documentation-first approach, file naming standards, technology stack requirements
