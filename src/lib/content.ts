import type {
  AboutContent,
  ContactContent,
  Dispatch,
  Project,
  ResumeContent,
  SiteMeta,
} from "./content-types";

export const siteMeta = {
  name: "Alan Tai",
  title: "Alan Tai",
  description:
    "Northwestern student building software for the people closest to the problem, lately clinicians and golf course greenkeepers.",
  location: "Cupertino and Evanston",
  issue: {
    number: "01",
    title: "Issue No. 01",
    label: "Issue 01",
  },
} satisfies SiteMeta;


export const about = {
  heading: "I build software for the people closest to the problem.",
  lede:
    "Hi, I'm Alan. I learned to make things in a student newsroom, long before I thought of software as the medium.",
  paragraphs: [
    "Reporting taught me to ask one more question before writing, and debate taught me to find the weakest assumption before someone else did. (If you get me started on either one, I will talk for a very long time.)",
    "Right now I'm at Northwestern studying industrial engineering and AI, building a chatbot for clinicians at AbbVie and leading a client team at Lambda Strategy. If none of that is interesting, ask me about geocaching.",
  ],
  pullQuote: "I just want to make things that work.",
  notes: [
    {
      label: "Start nearby",
      text: "I start with the people closest to the problem, then turn what repeats into something I can test.",
    },
    {
      label: "The whole job",
      text: "I move between research, product and code instead of treating the handoffs as somebody else's job.",
    },
    {
      label: "Use the thing",
      text: "I use the thing in the real world before I call it finished (this is how you find out it's broken).",
    },
  ],
  photos: [
    {
      src: "/images/about/alan-headshot.webp",
      alt: "Portrait of Alan Tai in a navy suit and purple tie outdoors.",
      caption: "The official version.",
      shape: "square",
    },
  ],
} satisfies AboutContent;

export const projects: readonly Project[] = [
  {
    id: "peel",
    image: {
      src: "/images/projects/editorial/peel-study.webp",
      alt: "Peel artwork with a white capsule, connected evidence cards, and a translucent red strip.",
    },
    name: "Peel",
    discipline: "AI evidence retrieval",
    year: "2026",
    featureOrder: 1,
    summary:
      "A HackMIT-winning prototype combining a phone-connected pill tester with an AI evidence engine.",
    detail:
      "I built the evidence engine using FastAPI and Elasticsearch to search regulatory and drug records and produce cited reports. Teammates built the hardware, mobile experience, and chemistry analysis.",
    stack: ["Python", "FastAPI", "Elasticsearch", "Firecrawl", "Three.js"],
    recognition:
      "HackMIT 2026: 1st Place Grand Prize and Elastic's Find the Signal sponsor award.",
    links: [
      { kind: "github", label: "Team repository", href: "https://github.com/viktorinkov/HackMIT-2026" },
    ],
  },
  {
    id: "turfiq",
    image: {
      src: "/images/projects/editorial/turfiq-study.webp",
      alt: "TurfIQ artwork with layered topographic terrain, a soil sensor, and a red maintenance route.",
    },
    name: "TurfIQ",
    discipline: "Field operations",
    year: "2026",
    featureOrder: 2,
    summary:
      "A field-operations app used by three Evanston-area golf courses to record soil moisture and plan maintenance.",
    detail:
      "As lead developer, I turned greenkeepers' field workflows into image-based soil-meter capture, shared readings, and weather-based forecasts that help crews plan their rounds.",
    stack: ["React", "TypeScript", "Supabase", "OpenAI Vision", "Mapbox"],
    links: [
      { kind: "prototype", label: "Live app", href: "https://dtc-2.vercel.app/" },
      { kind: "github", label: "Team repository", href: "https://github.com/marcohartono/DTC-2" },
    ],
  },
  {
    id: "lucid",
    name: "Lucid",
    discipline: "Medical screening",
    year: "2026",
    image: {
      src: "/images/projects/editorial/lucid-study.w720.webp",
      alt: "Lucid artwork with a contoured white dome, a black sensor wand, and a translucent red disc.",
    },
    summary:
      "A handheld brain-bleed screener prototype that reads tissue conductivity as it sweeps across a patient's head.",
    detail:
      "I built the software. A lead agent proposes possible bleeds, subagents test each one on a physics model of the head, and a skeptic agent challenges every finding before a person approves it. I also built the live bleed-map dashboard. A teammate led the idea and the science.",
    stack: ["Python", "LangChain", "LangGraph", "Claude", "pyEIT"],
    recognition:
      "HackPrinceton Fall 2026: Best Overall Hack, Best Use of Deep Agents, Best Physical AI Hack, and 2nd in Best Practical AI Innovation.",
    links: [
      { kind: "devpost", label: "Devpost", href: "https://devpost.com/software/lucid-k078qt" },
    ],
  },
  {
    id: "handoff",
    name: "Handoff",
    discipline: "Emergency response",
    year: "2026",
    image: {
      src: "/images/projects/editorial/handoff-study.w720.webp",
      alt: "Handoff artwork with folded white paper, a black relay block, and a translucent red pulse strip.",
    },
    summary:
      "A voice-and-vision assistant for paramedics that keeps one live record of the incident from the ambulance to the hospital.",
    detail:
      "I built the voice agent, the checks that keep it grounded, and the hospital dashboard. I also got to model the 3D-printed mount and finger clip.",
    stack: ["Python", "Pipecat", "Nemotron", "SpacetimeDB", "Raspberry Pi"],
    recognition: "Honorable mention in the SpacetimeDB track at HackUTD 2026.",
    links: [
      { kind: "github", label: "Team repository", href: "https://github.com/rishi-golla/hackutd26" },
    ],
  },
  {
    id: "freightline",
    name: "FreightLine",
    discipline: "Freight finance",
    year: "2026",
    image: {
      src: "/images/projects/editorial/freightline-study.w720.webp",
      alt: "FreightLine artwork with fanned white ledger sheets, black column marks, and a translucent red strip.",
    },
    summary:
      "A back office for freight brokers, run by nine AI agents that settle, audit and bill loads under fixed accounting rules.",
    detail:
      "I wired the agents together and built their live inbox, the backend that holds the audit trail, and the finance console. A teammate built the document intake.",
    stack: ["Python", "Next.js", "SpacetimeDB", "A2A protocol", "Apify"],
    recognition: "Won Apify's First Customer track at Cal Hacks 13.0.",
    links: [
      { kind: "github", label: "Team repository", href: "https://github.com/rishi-golla/calhacks-26" },
      { kind: "devpost", label: "Devpost", href: "https://devpost.com/software/tbd-i18cf9" },
    ],
  },
  {
    id: "traycer",
    name: "Traycer",
    discipline: "Food waste",
    year: "2026",
    image: {
      src: "/images/projects/editorial/traycer-study.w720.webp",
      alt: "Traycer artwork with a white compartment tray, black paper remnants, and a translucent red frame.",
    },
    summary:
      "A phone camera reads returned dining-hall trays and shows the leftovers as estimated cost, carbon and water.",
    detail:
      "I built the vision service and fine-tuned YOLO-World on synthetic tray images. On a synthetic test set, food precision went from 34% to 96% and recall from 50% to 79%. I also built the site.",
    stack: ["Python", "FastAPI", "YOLO-World", "OpenCV", "SpacetimeDB"],
    recognition: "2nd place in the SpacetimeDB and Notability tracks at MHacks 2026.",
    links: [
      { kind: "prototype", label: "Live site", href: "https://trayitforward.tech" },
      { kind: "github", label: "Team repository", href: "https://github.com/anton-3/traycer" },
    ],
  },
  {
    id: "greenchain",
    name: "GreenChain",
    discipline: "Supply chains",
    year: "2026",
    image: {
      src: "/images/projects/editorial/greenchain-study.w720.webp",
      alt: "GreenChain artwork with black paper nodes, taut threads, white platforms, and one red route through the network.",
    },
    summary:
      "A prototype that researches a company's suppliers, estimates their emissions and maps how they connect.",
    detail:
      "I built the agents that research the suppliers. The team combined that with an XGBoost emissions model and a Three.js globe to compare them.",
    stack: ["TypeScript", "Python", "Multi-agent systems", "XGBoost", "Three.js"],
    recognition: "Won three sponsor tracks at HackPrinceton Spring 2026.",
    links: [
      { kind: "github", label: "Team repository", href: "https://github.com/thejustjim/hackprinceton2026" },
      { kind: "devpost", label: "Devpost", href: "https://devpost.com/software/greenchain-1xglhu" },
    ],
  },
  {
    id: "architec",
    name: "Architec",
    discipline: "Energy systems",
    year: "2026",
    image: {
      src: "/images/projects/editorial/architec-study.w720.webp",
      alt: "Architec artwork with layered architectural planes, a black building volume, and a red translucent energy plane.",
    },
    summary:
      "A prototype that turns a commercial building's utility bills into ranked upgrades, with projected savings and payback.",
    detail:
      "I built the forecast from past bills, so owners can compare retrofits by how soon they should pay off. They can also change the assumptions and rank everything again (the savings are projections).",
    stack: ["Next.js", "FastAPI", "Gemini", "Mapbox", "Three.js"],
    recognition: "Placed 3rd of 70 projects and won the appifex AI track at WildHacks.",
    links: [
      { kind: "devpost", label: "Devpost", href: "https://devpost.com/software/audit-kc5eiw" },
    ],
  },
  {
    id: "arrival",
    image: {
      src: "/images/projects/editorial/arrival-study.w480.webp",
      alt: "Arrival artwork with financial documents passing through a translucent red gateway toward a black credit pass.",
    },
    name: "Arrival",
    discipline: "Financial access",
    year: "2026",
    summary:
      "A prototype that turns foreign rent history, bank statements and cash flow into a credit profile that immigrants can take with them.",
    detail:
      "I helped build the app and the AI that reads the financial records. The profile also comes with a digital pass.",
    stack: ["Next.js", "Hono", "LangGraph", "Supabase", "Prisma"],
    recognition: "Won 1st place at ALI Builds at the University of Chicago.",
    links: [
      { kind: "prototype", label: "Live prototype", href: "https://nori-u.vercel.app/" },
      { kind: "github", label: "Team repository", href: "https://github.com/z1ros/nori" },
    ],
  },
  {
    id: "terrablade",
    name: "TerraBlade",
    discipline: "Accessible product design",
    year: "2025",
    image: {
      src: "/images/projects/editorial/terrablade-study.w720.webp",
      alt: "TerraBlade artwork with a pale clay slab, black guide rails, and a broad red pulling grip.",
    },
    summary:
      "A clay slab former built with Envision Unlimited that halved forming time for artists with physical disabilities.",
    detail:
      "I led product direction on a team of four, through interviews, CAD, fabrication and user testing. We dropped the press designs because they were too heavy and took too much force.",
    stack: ["Fusion 360", "User research", "Rapid prototyping", "Fabrication"],
  },
  {
    id: "vox-vera",
    name: "Vox Vera",
    discipline: "Go-to-market strategy",
    year: "2026",
    image: {
      src: "/images/projects/editorial/vox-vera-study.w720.webp",
      alt: "Vox Vera artwork with black paper channels and white tokens converging on a red crop frame.",
    },
    summary:
      "A Lambda Strategy project on which channels and audiences Vox Vera should go after.",
    detail:
      "I went through LinkedIn and search data, then helped shape the strategy for legal, corporate and academic audiences.",
    stack: ["Market research", "Segmentation", "SEO", "Go-to-market strategy"],
  },
];

export const resume = {
  education: [
    {
      institution: "Northwestern University",
      program: "Industrial Engineering and Artificial Intelligence",
      location: "Evanston, Illinois",
      details: ["3.98 GPA"],
    },
  ],
  entries: [
    {
      id: "abbvie",
      kind: "current",
      organization: "AbbVie",
      role: "Jr. Business Systems Analyst",
      dates: "Sep 2026 to Present",
      summary:
        "Building an internal clinical chatbot as its sole engineer.",
      highlights: [
        "Cleared its data-access rules with IT and Security ahead of rollout to 40 clinicians.",
      ],
      marginalia: {
        label: "From the backlog",
        ariaLabel: "Read a personal note about AbbVie",
        text: "six clinician feedback sessions became the ranked backlog for the next releases.",
      },
    },
    {
      id: "wingrep",
      kind: "experience",
      organization: "WingRep",
      role: "GTM Engineering Intern",
      dates: "May 2026 to Sep 2026",
      summary:
        "Built AI automations and Salesforce integrations for a revenue-intelligence startup.",
      highlights: [
        "Shipped customer-facing Salesforce workflows and automated account research.",
      ],
      marginalia: {
        label: "From the call sheet",
        ariaLabel: "Read a personal note about WingRep",
        text: "weekly demos turned sales feedback into the next sprint's work.",
      },
    },
    {
      id: "ember-studios",
      kind: "experience",
      organization: "Ember Studios",
      role: "Founding Intern",
      dates: "Apr 2026 to Jul 2026",
      summary:
        "Built voice agents that help people preserve their memories.",
      highlights: [
        "Worked on the backend, monitoring and voice reliability.",
      ],
      marginalia: {
        label: "A note from the build",
        ariaLabel: "Read a personal note about Ember Studios",
        text: "the work is nda'd, but ask me what makes a conversation with a machine worth keeping.",
      },
    },
    {
      id: "forge",
      kind: "research",
      organization: "Northwestern Medicine, NNCI",
      role: "Data Science Researcher, FORGE Research Cohort",
      dates: "Jun 2026 to Sep 2026",
      summary:
        "Developed models to predict colorectal-cancer molecular markers from tissue images.",
      highlights: [
        "Reviewed model attention heat maps with pathologists.",
      ],
      marginalia: {
        label: "At slide scale",
        ariaLabel: "Read a personal note about the FORGE Research Cohort",
        text: "the model combined thousands of image tiles into a slide-level prediction.",
      },
    },
    {
      id: "copilot-ambassador",
      kind: "leadership",
      organization: "Microsoft",
      role: "Copilot Student Ambassador",
      dates: "Fall 2026 to Present",
      summary:
        "Selected as one of two Northwestern ambassadors for Microsoft's Fall 2026 Copilot program.",
      highlights: [],
      marginalia: {
        label: "First proposals",
        ariaLabel: "Read a personal note about the Copilot Student Ambassador program",
        text: "i proposed two campus events: a copilot tabling day and a hands-on demo for coursework.",
      },
    },
    {
      id: "italented",
      kind: "leadership",
      organization: "iTalented",
      role: "Founder and President",
      dates: "Sep 2024 to Present",
      summary:
        "Founded a 50-member computer science community and coached student projects.",
      highlights: [
        "Members went on to win eight ACSL national awards.",
      ],
      marginalia: {
        label: "The good scoreboard",
        ariaLabel: "Read a personal note about iTalented",
        text: "we do a problem set every week and critique each other's projects.",
      },
    },
    {
      id: "tamid",
      kind: "experience",
      organization: "TAMID Group",
      role: "Consultant",
      dates: "Apr 2026 to Jun 2026",
      summary:
        "Developed product and go-to-market recommendations for Button AI, an AI paralegal startup.",
      highlights: [
        "Translated competitor research into a pricing and fundraising deck.",
      ],
      marginalia: {
        label: "Deck rule",
        ariaLabel: "Read a personal note about TAMID Group",
        text: "the client used our research to rethink its market narrative.",
      },
    },
    {
      id: "teach-for-chicago-journalism",
      kind: "experience",
      organization: "Teach for Chicago Journalism, Northwestern Medill",
      role: "Administrative Aide",
      dates: "Sep 2025 to Jun 2026",
      summary:
        "Built operations and audience tools for a journalism program serving 1,000+ students.",
      highlights: [
        "Improved Mailchimp segmentation and built a React audience dashboard.",
      ],
      marginalia: {
        label: "Behind the byline",
        ariaLabel: "Read a personal note about Teach for Chicago Journalism",
        text: "i connected the program's records, emails and schedules.",
      },
    },
    {
      id: "thomson-reuters",
      kind: "experience",
      organization: "Thomson Reuters CS+Law Innovation Lab",
      role: "Research Fellow",
      dates: "Jan 2026 to May 2026",
      summary:
        "Built pipelines to evaluate language models on structured legal tasks.",
      highlights: [
        "Combined embeddings, clustering, and rubric-based evaluation with human review.",
      ],
      marginalia: {
        label: "Evaluation footnote",
        ariaLabel: "Read a personal note about the Thomson Reuters CS+Law Innovation Lab",
        text: "every model answered in the same format and got graded on the same rubric, so we could actually compare them.",
      },
    },
    {
      id: "lambda-strategy",
      kind: "current",
      organization: "Lambda Strategy",
      role: "Consultant, then Project Lead",
      dates: "Jan 2026 to Present",
      summary:
        "Leading a four-person team for a life-sciences client.",
      highlights: [
        "Earlier, recommended acquisition channels to Vox Vera for legal, corporate, and academic audiences.",
      ],
      marginalia: {
        label: "What survived",
        ariaLabel: "Read a personal note about Lambda Strategy",
        text: "the vox vera strategy drew on more than 1,000 marketing data points.",
      },
    },
    {
      id: "el-estoque",
      kind: "leadership",
      organization: "El Estoque Newsmagazine",
      role: "Editor-in-Chief",
      dates: "May 2024 to Jun 2025",
      summary:
        "Led reporting, editing, and production for a 65-member student newsroom.",
      highlights: [
        "Instituted a rule that every factual claim trace to a named primary source.",
      ],
      marginalia: {
        label: "Production-night inventory",
        ariaLabel: "Read a personal note about El Estoque Newsmagazine",
        text: "production nights were indesign crashes, missing photo credits, and half-eaten bags of chips.",
      },
    },
    {
      id: "monta-vista-debate",
      kind: "leadership",
      organization: "Monta Vista Debate",
      role: "President",
      dates: "Aug 2024 to Jun 2025",
      summary:
        "Led team operations and coached Public Forum debate while competing.",
      highlights: [
        "Won the 2025 NSDA Public Forum national title.",
      ],
      marginalia: {
        label: "Crossfire lesson",
        ariaLabel: "Read a personal note about Monta Vista Debate",
        text: "i had to know a case well enough to win with it, then well enough to teach it.",
      },
    },
    {
      id: "uc-santa-barbara",
      kind: "research",
      organization: "University of California, Santa Barbara",
      role: "Student Researcher, Spiking Neural Networks",
      dates: "Jul 2024 to Aug 2024",
      summary:
        "Studied neuromorphic learning systems.",
      highlights: [
        "Investigated backpropagation through spiking networks.",
      ],
      marginalia: {
        label: "A different clock",
        ariaLabel: "Read a personal note about the University of California Santa Barbara research",
        text: "these networks communicate in spikes, a bit like neurons do.",
      },
    },
    {
      id: "uc-merced",
      kind: "research",
      organization: "University of California, Merced",
      role: "Student Researcher, Computer Vision",
      dates: "May 2023 to Apr 2024",
      summary:
        "Researched crop nutrient detection from drone imagery.",
      highlights: [
        "Published the work as a sole-author paper at CONF-CDS 2024.",
      ],
      marginalia: {
        label: "First paper",
        ariaLabel: "Read a personal note about the University of California Merced research",
        text: "my first paper started with drone photos of winter crops.",
      },
    },
  ],
  recognition: [
    {
      title: "National Journalist of the Year",
      issuer: "Journalism Education Association",
      year: "2025",
      note: "",
    },
    {
      title: "Public Forum National Champion",
      issuer: "NSDA",
      year: "2025",
      note: "",
    },
    {
      title: "Nine-time hackathon winner",
      issuer: "Hackathons",
      year: "2022–2026",
      note: "Grand prize at HackMIT with Peel and best overall at HackPrinceton with Lucid.",
    },
  ],
} satisfies ResumeContent;

export const contact = {
  heading: "Get in touch about internships, research or a project.",
  links: [
    {
      kind: "email",
      label: "Email",
      display: "alantai@u.northwestern.edu",
      href: "mailto:alantai@u.northwestern.edu",
      external: false,
    },
    {
      kind: "linkedin",
      label: "LinkedIn",
      display: "alan-tai-nu",
      href: "https://www.linkedin.com/in/alan-tai-nu/",
      external: true,
    },
    {
      kind: "github",
      label: "GitHub",
      display: "@at350",
      href: "https://github.com/at350",
      external: true,
    },
    {
      kind: "x",
      label: "X",
      display: "@alan_tai1",
      href: "https://x.com/alan_tai1",
      external: true,
    },
    {
      kind: "devpost",
      label: "Devpost",
      display: "alantai19",
      href: "https://devpost.com/alantai19",
      external: true,
    },
    {
      kind: "goodreads",
      label: "Goodreads",
      display: "alan-tai",
      href: "https://www.goodreads.com/user/show/169946288-alan-tai",
      external: true,
    },
    {
      kind: "journalism",
      label: "Journalism archive",
      display: "Selected reporting",
      href: "https://alantaijournal.weebly.com/",
      external: true,
    },
  ],
} satisfies ContactContent;

export const dispatches = [
  {
    id: "why-a-magazine",
    status: "Site notes",
    label: "Site notes",
    published: "2026-08-13",
    title: "Why this site opens like a book",
    dek: "I wanted my work to come in an order, the way a magazine does.",
    body: [
      "Most portfolios ask you to choose between a grid and a resume. I ran a newsmagazine in high school, so I wanted a sequence instead: a cover, a letter, some features and a back page.",
      "The page turn is theater. While the paper moves you're watching a picture of the page, and once it lands it's a real web page again, so you can select the text and click the links. On a phone you get one page at a time, and if your device asks for less motion you get one long scroll (you can switch between them).",
    ],
  },
  {
    id: "in-defense-of-side-notes",
    status: "Site notes",
    label: "Site notes",
    published: "2026-08-13",
    title: "In defense of the side note",
    dek: "Why the resume has a little red number beside each job.",
    body: [
      "The neatest version of a career is rarely the most accurate one. A title and two dates are true, but they leave out the part I'd actually tell you about, like the half-eaten bags of chips on production night.",
      "So each role on the resume has a small note beside it. You can skip every one of them and still get a complete resume (but then you miss the chips).",
    ],
  },
] satisfies readonly Dispatch[];
