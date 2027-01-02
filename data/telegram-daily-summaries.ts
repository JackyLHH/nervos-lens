type TelegramDailySummary = {
  date: string;
  messageCount: number;
  participantCount: number;
  paragraphs: readonly string[];
};

export const telegramSummaryUpdatedAt = "2027-01-02T00:58:31.487Z";

// Counts only. Never publish the sender keys used to merge groups or dates.
export const telegramWindowParticipants = {
  through: "2027-01-01",
  last7Days: { count: 132, matchedDays: 7 },
  last30Days: { count: 241, matchedDays: 14 },
};

export const telegramDailySummaries: readonly TelegramDailySummary[] = [
  {
    "date": "2027-01-01",
    "messageCount": 43,
    "participantCount": 19,
    "paragraphs": [
      "A community member shared a hardware payment terminal running embedded Linux, prompting interest in creative ways to promote the technology. A question about missing decentralized finance data drew an explanation that the tracking service had previously covered only one part of the ecosystem.",
      "Participants debated whether a new term for artificial intelligence would better describe machine capabilities. Some questioned the lack of open discussion around the change, while others speculated that fresh branding could broaden its appeal. Whether the term would catch on remained uncertain."
    ]
  },
  {
    "date": "2026-12-31",
    "messageCount": 37,
    "participantCount": 18,
    "paragraphs": [
      "Participants discussed payment app testing, asking about launch timing and transfer speed. They discussed reducing delays in online tests and suggested using local currency for digital subscriptions.",
      "Other discussion focused on CKB’s visibility, market making and whether its valuation reflects demand."
    ]
  },
  {
    "date": "2026-12-30",
    "messageCount": 87,
    "participantCount": 27,
    "paragraphs": [
      "Participants expressed optimism about hackathon projects and debated whether decentralized finance is essential for broader adoption. Some questioned its mainstream appeal, while others highlighted emerging tools that could make native applications easier to build.",
      "Reports of an exchange flagging CKB prompted concerns about trading volume and possible delistings elsewhere. Others questioned the wider impact, arguing that trading activity varies across exchanges."
    ]
  },
  {
    "date": "2026-12-29",
    "messageCount": 38,
    "participantCount": 24,
    "paragraphs": [
      "Participants speculated about a possible price recovery, with some concerned that a failure to rebound could lead to further losses.",
      "A separate discussion touched on funding for a decentralized organization working on web technologies."
    ]
  },
  {
    "date": "2026-12-28",
    "messageCount": 50,
    "participantCount": 24,
    "paragraphs": [
      "Developers shared progress on payment-based access and applications that offer rewards. Market discussion focused on recent price declines and whether support would hold.",
      "Participants discussed trade-offs between hash-based and lattice-based post-quantum signatures, including long-term storage, signature size and speed. They also raised wallet support, migration, backup and recovery as factors in adoption."
    ]
  },
  {
    "date": "2026-12-27",
    "messageCount": 48,
    "participantCount": 24,
    "paragraphs": [
      "Participants discussed support for more tokens in payment channels, cross-chain swap tests and an invitation to try a multiplayer browser game.",
      "Some questioned how projects pay for promotion. Traders also debated whether following large market participants can leave smaller traders exposed to liquidations."
    ]
  },
  {
    "date": "2026-12-26",
    "messageCount": 47,
    "participantCount": 27,
    "paragraphs": [
      "Discussion touched on how to balance long-term technical development with efforts to grow CKB adoption. One question was how many of the project’s original founders are still active."
    ]
  },
  {
    "date": "2026-12-25",
    "messageCount": 67,
    "participantCount": 22,
    "paragraphs": [
      "Participants discussed whether growing interest in post-quantum security could draw attention to CKB. Some saw an opening for the ecosystem, while others pointed out that competing networks can upgrade too.",
      "A separate exchange questioned how much CKB ecosystem organizations still hold and which balances can be checked publicly."
    ]
  },
  {
    "date": "2026-12-24",
    "messageCount": 50,
    "participantCount": 25,
    "paragraphs": [
      "Participants exchanged troubleshooting suggestions for a Neuron update problem and compared wallets that support CKB. A separate discussion asked how to identify ecosystem fund holdings on-chain and what information is public about the fund’s multisig signers.",
      "Market discussion focused on whether the recent price range was a pause before a rebound or a sign that CKB could remain under pressure."
    ]
  },
  {
    "date": "2026-12-23",
    "messageCount": 66,
    "participantCount": 34,
    "paragraphs": [
      "Participants discussed how networks might adopt post-quantum signatures and the work involved in updating wallets, applications and users. They also asked what could turn CKB’s technical flexibility into practical adoption, pointing to the Fiber hackathon and reusable streaming payments.",
      "Governance discussion covered the failed QuotaCell vote and a proposed backup executor for CKAutomata. Participants also shared a passkey wallet prototype with sponsored transaction fees and invited testers for a CKB poker game."
    ]
  },
  {
    date: "2026-12-22",
    messageCount: 101,
    participantCount: 25,
    paragraphs: [
      "Participants discussed the sharp drop in CKB and whether it could recover without setting a new low. A separate discussion examined how block demand affects transaction fees and how ongoing issuance fits into CKB’s economic model.",
      "Discussion also covered a request for votes on a shared spending tool and a follow-up grant proposal for CKB educational content."
    ]
  },
  {
    date: "2026-12-21",
    messageCount: 98,
    participantCount: 30,
    paragraphs: [
      "Participants discussed how CKB could make its case to developers, businesses and institutions. Some supported leading with quantum resistance. Others asked for more concrete examples of what organizations could use today and pointed to Fiber and the recent payments hackathon as examples of developer interest.",
      "Discussion also covered a Fiber prototype for splitting group expenses, a mobile Fiber wallet prototype and a reported macOS update issue with Neuron.",
    ],
  },
  {
    date: "2026-12-20",
    messageCount: 64,
    participantCount: 29,
    paragraphs: [
      "Participants discussed how to turn interest in post-quantum technology into regular use of CKB applications. They pointed to stablecoins, easier wallets and an application people would keep using. They also discussed how to help newcomers find active places to ask questions.",
      "Governance discussion covered a proposal to fund more CKB educational content. Some questioned its value, while others asked how suspicious endorsements would be reviewed before a proposal advances to a token-holder vote. A separate voting reminder drew attention to a proposal approaching its deadline below the approval threshold.",
    ],
  },
  {
    date: "2026-12-19",
    messageCount: 116,
    participantCount: 35,
    paragraphs: [
      "Participants welcomed the range of Fiber hackathon projects and asked when results would be announced. They discussed where merchant payment tools could help, including businesses that rely on bank transfers, and suggested making it easier for builders to combine and reuse existing tools.",
      "Other discussion covered wallet maintenance, Fiber integration and migration planning. Market views were mixed, with some seeing the current price range as an opportunity and others expecting a broader correction.",
    ],
  },
  {
    date: "2026-12-18",
    messageCount: 63,
    participantCount: 16,
    paragraphs: [
      "Participants discussed funding more community communications work. They suggested assessing contributor quality up front and finding ways for independent contributors and official channels to build on each other's work. Others invited builders to collaborate on a shared project.",
      "Governance updates covered voting on QuotaCell and CKAutomata and a correction to KeyMe’s proposal record. A builder also shared an Android testnet prototype that runs a Fiber node on the phone.",
    ],
  },
  {
    date: "2026-12-17",
    messageCount: 66,
    participantCount: 27,
    paragraphs: [
      "Fiber hackathon teams compared test runs of payment links, conditional payouts and mobile wallets. Feedback led to fixes for passkey setup and payment links that failed in a fresh browser. Testers also flagged confusing payment flows and double-payment risks. Participants asked how to submit their work and give judges access to private repositories.",
      "Community Fund DAO discussion covered two proposals moving into voting and continued questions about whether automated Nervos DAO withdrawals address a clear user need.",
    ],
  },
  {
    date: "2026-12-16",
    messageCount: 146,
    participantCount: 34,
    paragraphs: [
      "Fiber hackathon teams tested one another’s demos for task payouts, payment links, and cash pickup. The feedback identified concrete problems to fix before judging, including mobile passkey compatibility, restarting a test session, and making the payment network clear to testers.",
      "A Community Fund DAO update said the first grant payment would be held pending a correction to the team and authorship record.",
    ],
  },
  {
    date: "2026-12-15",
    messageCount: 54,
    participantCount: 26,
    paragraphs: [
      "QuotaCell’s voting update prompted questions about who would fund an independent audit before mainnet and whether applications planned to integrate its SDK. Fiber hackathon builders discussed testnet token support and asked how judging would treat products that might face licensing requirements after launch.",
    ],
  },
  {
    date: "2026-12-14",
    messageCount: 42,
    participantCount: 19,
    paragraphs: [
      "QuotaCell cleared the community endorsement threshold for voting. Discussion of CKAutomata raised questions about sustaining independent executors and whether withdrawal automation solves a problem depositors care about.",
      "Fiber hackathon teams shared swap and conditional-payment demos. Builders compared options for hosting their nodes and presenting demos to judges.",
    ],
  },
  {
    date: "2026-12-13",
    messageCount: 66,
    participantCount: 21,
    paragraphs: [
      "Fiber builders discussed using hold invoices for escrow, including who could verify work and control settlement. Another demo explored paying for AI responses as they stream. Nervos DAO discussion covered how inflation compensation and withdrawal timing affect depositors.",
    ],
  },
  {
    date: "2026-12-12",
    messageCount: 87,
    participantCount: 28,
    paragraphs: [
      "Builders shared Fiber payment-link demos for merchant checkout and paying freelancers after approval. Participants also asked about hackathon registration and whether projects needed a verified domain for judging.",
    ],
  },
  {
    date: "2026-12-11",
    messageCount: 120,
    participantCount: 36,
    paragraphs: [
      "Hackathon discussion focused on submissions and how to test on the intended network. A separate wallet discussion asked which products already support post-quantum signing.",
    ],
  },
  {
    date: "2026-12-10",
    messageCount: 77,
    participantCount: 26,
    paragraphs: [
      "Community Fund DAO updates covered verification of the KeyMe vote and progress on QuotaCell and CKAutomata endorsements. Developers also discussed access to testnet funds for Fiber experiments.",
    ],
  },
  {
    date: "2026-12-09",
    messageCount: 53,
    participantCount: 29,
    paragraphs: [
      "Fiber builders compared public testnet nodes with self-hosted options that could stay online through judging. QuotaCell’s proposer shared a testnet demonstration and asked for feedback on the next phase of the shared-budget tool.",
    ],
  },
  {
    date: "2026-12-08",
    messageCount: 76,
    participantCount: 24,
    paragraphs: [
      "Developers explored how an AI agent could initiate payments through Fiber and connect to a node or wallet. A separate discussion covered the role of a CKB node in wallet workflows.",
    ],
  },
  {
    date: "2026-12-07",
    messageCount: 152,
    participantCount: 34,
    paragraphs: [
      "Quantum Purse and Trezor hardware prompted questions about testing post-quantum signing and how a hardware device would work with the desktop wallet. Fiber builders compared notes on node APIs, payment channels, and invoices.",
    ],
  },
  {
    date: "2026-12-06",
    messageCount: 132,
    participantCount: 42,
    paragraphs: [
      "Fiber testing discussions covered how payments behave across nodes and what happens when a hold invoice expires. Participants also revisited Quantum Purse and what newer signature options could mean for wallet security.",
    ],
  },
  {
    date: "2026-12-05",
    messageCount: 370,
    participantCount: 58,
    paragraphs: [
      "Participants debated when quantum computing could pose practical risks and how CKB might prepare. Bitcoin came up as a point of comparison, while Pocket Node drew attention in a separate wallet discussion.",
    ],
  },
  {
    date: "2026-12-04",
    messageCount: 119,
    participantCount: 35,
    paragraphs: [
      "Fiber hackathon participants discussed building on testnet and preparing submissions. Quantum Purse came up in a separate discussion about trying post-quantum signing in a real wallet.",
    ],
  },
  {
    date: "2026-12-03",
    messageCount: 177,
    participantCount: 48,
    paragraphs: [
      "A Quantum Purse test brought offline signing and broadcasting through a CKB node into the post-quantum discussion. Clasp also shared an update about moving its Fiber nodes to v2 channels.",
    ],
  },
  {
    date: "2026-12-02",
    messageCount: 57,
    participantCount: 19,
    paragraphs: [
      "Fiber discussion covered running nodes and testing the network. Wallet users asked about transfers following CKBull’s transition to Bitcoin Light.",
    ],
  },
  {
    date: "2026-12-01",
    messageCount: 27,
    participantCount: 10,
    paragraphs: [
      "The Community Fund DAO announced that its voting site was back online. Hackathon registration discussion centered on browser compatibility and completing a wallet signature.",
    ],
  },
];
