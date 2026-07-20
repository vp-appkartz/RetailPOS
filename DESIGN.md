# Design System Specification

## 1. Overview & Creative North Star

### Creative North Star: The Precision Ledger
This design system moves away from the "template-heavy" look of traditional SaaS to embrace an **Editorial Precision** aesthetic. In the context of an invoice portal, our goal is to transform dry financial data into a high-end, authoritative experience. We achieve this by prioritizing intentional asymmetry, expansive whitespace, and a sophisticated interplay of deep purples and tiered neutrals. 

Unlike standard dashboards that rely on rigid grids and heavy borders, this system utilizes **Tonal Layering** and **Optical Breathing Room** to guide the user's eye. The interface should feel like a premium digital concierge: effortless, expensive, and impeccably organized.

---

## 2. Token Specifications & Color Strategy

The palette is anchored by a regal deep purple, supported by a sophisticated range of cool-toned neutrals. 

### Core Color Tokens (Sourced from Stitch Settings)
- **Background / Surface Base:** `#f7f9fb`
- **Surface Container (Low):** `#f2f4f6`
- **Surface Container (Lowest):** `#ffffff` 
- **Primary:** `#3525cd`
- **Primary Container:** `#4f46e5`
- **Secondary Container:** `#6063ee` (Used for "Paid" or "Success" states)
- **Error Container:** `#ffdad6`
- **On Surface (Text):** `#191c1e`
- **On Surface Variant (Secondary Text):** `#464555`
- **Outline Variant (Ghost Border):** `#c7c4d8`

### The "No-Line" Rule
**Explicit Instruction:** Do not use 1px solid borders to define sections or containers. Structural boundaries must be created through background color shifts or tonal transitions. For example, a `surface-container-low` card sitting on a `background` provides all the definition a professional UI needs without the visual "noise" of a stroke.

### Surface Hierarchy & Nesting
Treat the UI as a series of physical layers. Use the `surface-container` tiers to create "nested" depth:
*   **Base Layer:** `background` (#f7f9fb)
*   **Secondary Sectioning:** `surface-container-low` (#f2f4f6)
*   **Content Cards:** `surface-container-lowest` (#ffffff)
*   **Elevated Modals/Flyouts:** `surface-bright` (#f7f9fb)

### The "Glass & Gradient" Rule
To elevate the experience, use **Glassmorphism** for floating elements like navigation bars or hover-states. Apply a semi-transparent `surface` color with a `backdrop-blur` of 12px–20px. 
*   **Signature Textures:** For primary Action Buttons or Hero Headers, utilize a subtle linear gradient from `primary` (#3525cd) to `primary_container` (#4f46e5). This adds a "lithographic" quality that flat colors cannot replicate.

---

## 3. Typography: Editorial Authority

We use a high-contrast pairing of **Manrope** and **Inter** to balance personality with extreme legibility.

*   **Display & Headlines (Manrope):** These are our "Editorial" voices. Use `display-lg` through `headline-sm` for page titles and major section headers. Manrope’s geometric yet warm nature provides the "High-End SaaS" feel.
*   **Body & Labels (Inter):** The "Workhorse." Use `body-md` for all data entry and `label-sm` for metadata. Inter’s tall x-height ensures that even complex invoice line items remain crisp and readable at small sizes.
*   **Intentional Scale:** Do not be afraid of the size gap. A `display-md` title next to a `body-sm` metadata label creates a sophisticated hierarchy that feels intentional and modern.

---

## 4. Elevation & Depth: Tonal Layering

Traditional box shadows are often a crutch for poor layout. In this system, we prioritize **Natural Depth**.

*   **The Layering Principle:** Place a `surface-container-lowest` (pure white) card on top of a `surface-container` (soft grey) background. The contrast alone provides enough "lift."
*   **Ambient Shadows:** If a shadow is required (e.g., a floating "Save" bar), it must be ultra-diffused. 
    *   *Spec:* `0px 12px 32px rgba(25, 28, 30, 0.06)`. 
    *   The shadow color is derived from `on-surface`, not pure black, to mimic natural light.
*   **The "Ghost Border" Fallback:** For input fields or accessibility-critical containers, use a "Ghost Border": the `outline-variant` token (#c7c4d8) at **20% opacity**. It should be felt, not seen.
*   **Glassmorphism:** Use for persistent navigation or tooltips. It allows the brand colors of the `background` to bleed through, making the portal feel like one integrated environment rather than separate boxes.

---

## 5. Components: Refined Utility

### Buttons
*   **Primary:** Gradient of `primary` to `primary_container`. White text. `xl` roundedness (0.75rem). No border.
*   **Secondary:** `surface-container-high` background with `on-surface` text.
*   **Tertiary/Ghost:** No background. `primary` text. High-contrast hover state with a subtle `primary_fixed` background.

### Input Fields (Crucial for Invoices)
*   **Styling:** Use `surface-container-lowest` for the fill. Instead of a heavy border, use a 1px "Ghost Border."
*   **States:** On focus, transition the border to a 2px `primary` stroke. Labels should use `body-sm` in `on-surface-variant` to maintain a clean, "uncluttered" look during heavy data entry.

### Cards & Lists
*   **Forbidden:** Divider lines.
*   **Replacement:** Use vertical white space (8px, 16px, or 24px) or a subtle shift to `surface-container-low` for alternating rows. This keeps the invoice list feeling light and expansive.

### Invoice Line Items (New Component)
*   **Structure:** Use a `surface-container-lowest` wrapper. 
*   **Alignment:** Use tabular numbers for currency. Right-align all financial figures to ensure the decimal points create a vertical "spine" for the user's eye to follow.

---

## 6. Do’s and Don'ts

### Do
*   **Do** use the `xl` (0.75rem) corner radius for large containers and `md` (0.375rem) for smaller elements like chips.
*   **Do** prioritize "Over-Spacing." If a section feels crowded, double the white space.
*   **Do** use `secondary_container` for "Paid" or "Success" states to keep the purple-tonality consistent.

### Don't
*   **Don't** use 100% black text. Always use `on-surface` (#191c1e) for better visual comfort.
*   **Don't** use standard "Material" shadows. Our shadows must be larger and much lighter (4-8% opacity).
*   **Don't** place a border on a card. If the card isn't visible against the background, change the background color, not the card's border.
*   **Don't** use "Alert Red" for everything. Use `error_container` (#ffdad6) for backgrounds to keep the UI from feeling "shouty."

---
*Director's Note: Every pixel should feel like a choice, not a default. If a component looks like it could belong to any other SaaS app, it isn't finished yet.*
