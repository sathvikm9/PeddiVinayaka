# Report artwork

`dada-logo.png` is a transparent-background cutout derived from the original
project-provided red DADA title artwork (`dada-title.jpg` in the dashboard).
The background-extraction edit was instructed to preserve the existing
distressed wordmark, not typeset or redesign a substitute logo. The report
embeds this PNG directly, rather than spelling DADA in a display font.

Report text and all data are deterministic SVG-to-PNG output. AI image
generation is not used to generate numbers or tables. The white layout uses
the bundled OFL-licensed fonts, original red branding, and readable table rules.

The PNG report omits the old snapshot subtitle and three footer paragraphs.
Gross remains explicitly estimated, unknown table values remain N/A, and the
underlying JSON/website/email explanations keep data-quality details. Dollar
values show cents so state and chain totals reconcile to the exact same sums.

Static IBM Plex Sans Medium/SemiBold/Bold fonts are bundled so server output
uses real font weights, with bold table headers and larger near-black body text.

The actual scan instant is displayed in both America/Chicago and Asia/Kolkata,
with a full date on each line so IST date rollover is explicit. Total Gross
and Tickets Booked use rose and warm-gold highlighted cards, respectively.

Report email delivery is separately gated by the repository variable
`DADA_REPORT_EMAIL_ENABLED`. It is currently false at the user's request after
Gmail rejected the configured credentials. Rendering, publication, downloads
and the three daily seat slots continue unchanged. Only enable delivery after
the owner updates the SMTP secret and explicitly requests email to resume.
