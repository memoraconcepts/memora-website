# Memora website: change log

Live site: https://memoraconcepts.com
Source: GitHub memoraconcepts/memora-website (branch main). Every push to main goes live on Netlify within about a minute.
This folder on the Desktop is a copy of the live site files, refreshed after each change.

## 29 Nov 2026 (evening): search visibility

- **New page: /graphic-design/** ("Graphic design company in Kampala, Uganda"). Posters, flyers, banners, brochures, menus, social graphics; one-off or monthly plan; 5 FAQs. Added to the Services menu, footer, homepage services and Mo.
- **New case study page: /work/manyatta-homecoming/** with all 8 photos as real page content (search engines can now see them) plus the tap-to-enlarge gallery. The Work page links to it.
- **Homepage** now says "Branding & Graphic Design Company in Kampala, Uganda" in the title, description and headline. Search-engine data lists graphic design as a service and Kenya as an area served.
- **llms.txt added** at memoraconcepts.com/llms.txt: a plain summary of who Memora is, services, contacts and how work is credited, for AI assistants.
- Sitemap now lists 11 pages.

## 29 Nov 2026

- **New project: Manyatta Homecoming (Nairobi, Kenya).** Event design and branding by Memora for Bakozi East Africa. Credited on the site as "Designed and branded by Memora for Bakozi East Africa".
- **Photo gallery.** The project opens on the stage shot. Clicking it (or "View all 8 photos") opens a gallery with arrows, thumbnails and swipe on phones. It is first on the Work page, first on the homepage grid and first in the moving reel.
- 8 photos added (img/manyatta_1 to manyatta_8). Seven of them are cut from the AI-enhanced collages, which have some warped small print; swap in the original camera photos when they arrive.
- The gallery is reusable: any future project can get one by adding it to js/gallery.js.

## 17 Oct 2026

- **No prices on the site.** All rates removed from pages, FAQs, search-engine data and Mo. Visitors are asked to request a quote instead.
- **Pricing page retired.** /pricing/ now forwards to /contact/, which is set up as "Request a quote". You can delete the old "pricing" folder from this Desktop copy.
- **Menu:** Work · Services · Founding offer · About · Contact, with a "Get a quote" button.
- **About half the wording cut** (about 5,000 words down to 2,650). Every page keeps its heading, a one-line intro, a short list, the steps and 3–4 short FAQs.
- **Homepage:** removed the "Pick the model that fits" price cards and the Field notes section. The founding offer is now a single band.
- **Mo** points visitors to "Get a quote" instead of giving prices.
- Internal rates now live in a separate price list (Claude Docs: "Memora price list (internal)").

## 14 Oct 2026 (afternoon)

- Added X (https://x.com/memoraug) alongside LinkedIn, shown as round icons in the footer of every page, in the contact card on the homepage and contact page, and in the "Let's make it Memora-ble" band on the service pages.
- X is listed in the search-engine data (structured data) next to LinkedIn.
- The footer now leaves room at the bottom so the "Ask Mo" button never covers the icons.

## 14 Oct 2026

**Menu and pages**
- Every menu item now opens its own page: Work · Services (Activations & events, Brand identity & logos, Social & TikTok content, Agency design desk) · Pricing · Founding offer · About · Contact, plus a "Start a project" button.
- On phones, a Menu button opens the full list.
- The logo takes you home; there is no separate "Home" item.
- New pages: /agency-design-desk/ (for BTL and PR agencies) and /founding-offer/ (first month at half price on each plan).
- The homepage is now a short summary that links out to each page.
- The hidden "Site insights" admin panel was removed from the public code.
- The sitemap lists all 10 pages.

**Messages**
- The contact form (/contact/) has two buttons. "Send by email" delivers the brief to info@memoraconcepts.com. "Send on WhatsApp" opens WhatsApp with the message ready and also sends a copy to the inbox.
- Mo, the chat assistant, is on every page. When a visitor leaves their details, Mo sends them to info@ with the chat history, and it offers WhatsApp and email buttons for a live reply.
- Delivery runs through Netlify Forms (forms "enquiry" and "mo-lead"). The email notification goes to info@memoraconcepts.com. The free plan covers 100 messages a month.
- Netlify emails come from formresponses@netlify.com. The first ones landed in Zoho Spam: mark them "Not spam" and add netlify.com to the Zoho allowlist.

**Decisions**
- Keep short page addresses (/activations/, not long keyword URLs).
- Add an Industries menu only once 2–3 real pages exist. Next page: /afcon-2027/.

## Still open
- Search Console + Bing Webmaster: verify the site and submit the sitemap (needs a DNS record at Cloudflare).
- Free profiles on Clutch, Sortlist, TechBehemoths, GoodFirms, DesignRush and Dribbble (these own page one for "branding company Uganda").
- Manyatta: replace the enhanced images with the original camera photos.
- Confirm Netlify emails land in the inbox after the allowlist. If not, switch to Resend (email sent from your own domain).
- Founding offer fine print: what "locked for life" means after a pause or cancel.
- Agency design desk rate card (the site says "on request").
- Google Search Console and Google Business Profile.
- AI answers for Mo (optional, small cost per chat).
