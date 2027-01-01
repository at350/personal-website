/* The long version of a project. A project with an entry here gets its own
   page at /projects/<id> (src/routes/CaseStudyPage.tsx), printed at build time,
   and its project file links to it. Its name and main links stay in content.ts.

   The pictures carry the page. A study is two or three paragraphs of plain
   prose, about 150 words, and says who did what and what is only a demo. Every
   claim comes from the team's public repository, a public article, or Alan. */

export interface CaseFigure {
  src: string;
  alt: string;
  /** Only when the picture needs it, to say what is real and what is a demo. */
  caption?: string;
  width: number;
  height: number;
  /** An upright picture, such as a phone screen, that sits beside another. */
  upright?: boolean;
}

export interface CaseStudy {
  /** The id of its project in content.ts. */
  id: string;
  dek: string;
  /** What a search result prints under the title: 50 to 160 characters. */
  description: string;
  opening: CaseFigure;
  passages: readonly { text: string; figures?: readonly CaseFigure[] }[];
  /** Links beyond the project's own. */
  links?: readonly { label: string; href: string }[];
}

export const caseStudies: readonly CaseStudy[] = [
  {
    id: "peel",
    dek: "A pill tester made from $30 of parts, with a search engine for drug recalls behind it.",
    description:
      "Peel tests a pill with $30 of parts and checks it against drug recalls. It won the grand prize at HackMIT 2026.",
    opening: {
      src: "/images/projects/case/peel-tester.webp",
      alt: "The Peel tester: a painted orange sphere with a green stem, a small screen, and a cable to a phone.",
      width: 1600,
      height: 900,
    },
    passages: [
      {
        text: "The WHO estimates that one in ten medicines in low- and middle-income countries is substandard or fake, and many of the instruments that can tell cost tens of thousands of dollars. Four of us built Peel in 24 hours at HackMIT 2026, where it won the grand prize. You photograph the bottle and the tablet, then drop the tablet in water while the tester watches it dissolve.",
      },
      {
        text: "My part was the software that works out what those observations mean. It checks them against recalls from five regulators and the US drug registry, searches the web when the records run out, and writes a report with its sources attached. I also made the Atlas, a map of the lots, makers and recalls that different scans have in common.",
        figures: [
          {
            src: "/images/projects/case/peel-atlas.webp",
            alt: "The Peel Atlas: a dark 3D graph of medicines, lots, and regulators, with red links from one lot to two falsified-medicine alerts.",
            caption: "The Atlas, with demo scans and real recall records.",
            width: 1600,
            height: 1000,
          },
        ],
      },
      {
        text: "Peel is careful about what it claims. Different makers reuse the same lot numbers, so the product has to match as well before Peel calls something a recall. It can tell you that a pill should go to a lab, but never that the pill is safe.",
      },
    ],
    links: [
      { label: "Peel Atlas", href: "https://at350.github.io/peel-atlas/" },
      { label: "Demo video", href: "https://youtu.be/Yiu2wGKJ6AM" },
      {
        label: "RIT news story",
        href: "https://www.rit.edu/news/rit-student-wins-hackmit-low-cost-medicine-testing-device",
      },
    ],
  },
  {
    id: "turfiq",
    dek: "A phone app that turns a greenkeeper's moisture readings into a map of the whole course.",
    description:
      "TurfIQ turns a greenkeeper's soil-moisture readings into a shared map of the course and a forecast for each green.",
    opening: {
      src: "/images/projects/editorial/turfiq-study.webp",
      alt: "TurfIQ artwork with layered topographic terrain, a soil sensor, and a red maintenance route.",
      width: 1254,
      height: 1254,
    },
    passages: [
      {
        text: "Greenkeepers walk the course with a moisture probe and take a reading at each green, and those numbers often end up on a clipboard. With TurfIQ they photograph the probe's screen instead. The app reads the number, works out which green they are standing on, and adds it to a map the whole crew can see.",
        figures: [
          {
            src: "/images/projects/case/turfiq-capture.webp",
            alt: "TurfIQ's capture screen for hole 7, with a photo button, a reading of 18.4 percent marked optimal, and a submit button.",
            width: 720,
            height: 1558,
            upright: true,
          },
          {
            src: "/images/projects/case/turfiq-heatmap.webp",
            alt: "TurfIQ's analysis screen, a map of 18 greens colored from dry orange to wet blue, above the trend line for green 7.",
            caption: "Both screens show demo readings.",
            width: 720,
            height: 1558,
            upright: true,
          },
        ],
      },
      {
        text: "I was the lead developer. We made the first version for Winnetka Golf Course in May 2026, and three courses around Evanston use it now. Greens dry at different rates, so each one gets its own small forecast, refitted every night from its past readings and the week's weather. The crew confirms every number before it is saved, and what to do about it stays their call.",
      },
    ],
  },
  {
    id: "lucid",
    dek: "A handheld prototype that looks for a brain bleed before the ambulance reaches a hospital.",
    description:
      "Lucid is a handheld prototype that screens for a brain bleed before the hospital. It won best overall at HackPrinceton.",
    opening: {
      src: "/images/projects/case/lucid-probe.webp",
      alt: "The Lucid probe: a black cylinder painted with an orange tiger, on a hospital cart beside a stethoscope.",
      width: 1536,
      height: 1024,
    },
    passages: [
      {
        text: "Finding a brain bleed usually takes a CT scanner, so paramedics have to choose a hospital before anyone knows. Four of us built Lucid over a weekend at HackPrinceton, where it won best overall. A medic holds it to eight spots around the head, and in under 40 seconds it shows whether a bleed is likely and where.",
        figures: [
          {
            src: "/images/projects/case/lucid-dashboard.webp",
            alt: "The Lucid dashboard: Bleed likely, left temporal, 22 mL, with a red area on a 3D brain and an approval card for the medic.",
            caption: "The dashboard, running on a simulated scan.",
            width: 1600,
            height: 1000,
          },
        ],
      },
      {
        text: "I wrote the software. An agent compares the readings with 96 simulated bleeds, then a second agent tries to prove it wrong. The final call belongs to a fixed rule in the code, which the agents can make more cautious but never more certain. Once the medic approves, the surgeon gets the result as a text message and can reply with questions.",
        figures: [
          {
            src: "/images/projects/case/lucid-inside.webp",
            alt: "The probe opened on a table: one half full of circuit boards and colored wires, the other lined with copper.",
            width: 476,
            height: 720,
            upright: true,
          },
          {
            src: "/images/projects/case/lucid-handoff.webp",
            alt: "A text thread: Lucid reports a likely bleed, answers a question about it, refuses Ok as an answer, and records ACCEPT.",
            caption: "A test run, with a teammate playing the surgeon.",
            width: 720,
            height: 1157,
            upright: true,
          },
        ],
      },
      {
        text: "The idea and the science came from a teammate. Lucid has not been tested on people, and every patient so far is simulated. The next step is to try the probe on phantoms, the stand-ins for human tissue that medical scanners are tested on.",
      },
    ],
    links: [
      { label: "Repository", href: "https://github.com/at350/hackprinceton-fall-2026" },
      { label: "Demo video", href: "https://youtu.be/IY0Rr7l58Eg" },
    ],
  },
];

export const caseStudyFor = (id: string | undefined): CaseStudy | undefined =>
  caseStudies.find((study) => study.id === id);

export const caseStudyPath = (id: string) => `/projects/${id}`;
