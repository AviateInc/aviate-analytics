export type DocumentedOrderAdjustment = {
    file: string;
    category:
        | "File reference"
        | "Award date"
        | "Purchase reference"
        | "Follow-on release"
        | "Finance review";
    quoteWerksNumber: string;
    quoteWerksId: string;
    trackerNumber: string | null;
    trackerId: string | null;
    documentedOn: string;
    adjustment: string;
    evidence: string;
};

const documentedOn = "2026-12-29";
const financeReviewedOn = "2026-12-30";

// Release, QuoteWerks ID, Tracker ID, Finance pretax cents, Finance total cents.
const financeReleases = [
    [1, "229236", "67493", 110735, 120424],
    [2, "229240", "67494", 65246, 70955],
    [3, "229244", "67495", 76024, 82676],
    [4, "229246", "67496", 244746, 266161],
    [5, "229253", "67497", 153440, 166866],
    [6, "229360", "67498", 640036, 699239],
    [7, "229697", "67506", 14432, 15767],
    [8, "229728", "67507", 163838, 178993],
    [10, "230080", "67516", 50759, 55454],
    [11, "230107", "67517", 212161, 231786],
    [12, "230328", "67521", 402278, 439489],
    [13, "230584", "67526", 1142655, 1248351],
    [14, "231285", "67558", 481167, 525675],
    [15, "231390", "67559", 34646, 37851],
    [16, "231505", "67560", 313320, 342302],
    [17, "231644", "67561", 3735, 4080],
    [18, "231884", "67566", 308480, 337014],
] as const;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const keepStock = [
    {
        slot: 9,
        quoteWerksId: "230075",
        trackerId: "67513",
        evidence:
            "KeepStock confirmation KS20202821 and the corrected invoice reference in the release email.",
    },
    {
        slot: 15,
        quoteWerksId: "231390",
        trackerId: "67559",
        evidence:
            "Plant requisition K15 and the agency release email referencing 7251-G26287-01-K15.",
    },
    {
        slot: 17,
        quoteWerksId: "231644",
        trackerId: "67561",
        evidence:
            "KeepStock processing approval KS20284477. QuoteWerks shows $37.35 pretax and Tracker shows $37.50. The amount remains in review.",
    },
    {
        slot: 19,
        quoteWerksId: "232673",
        trackerId: "67589",
        evidence:
            "KeepStock confirmation KS20332116 and the agency release email identifying order 19.",
    },
    {
        slot: 24,
        quoteWerksId: "235114",
        trackerId: "67675",
        evidence:
            "KeepStock processing approval KS20410173 and the agency release email identifying order 24.",
    },
];

const followOnReleases = [
    { slot: 25, quoteWerksId: "235126", subtotal: "$1,247.16" },
    { slot: 26, quoteWerksId: "235207", subtotal: "$2,515.27" },
    { slot: 27, quoteWerksId: "235276", subtotal: "$178.04" },
    { slot: 28, quoteWerksId: "235884", subtotal: "$235.94" },
];

export const documentedOrderAdjustments: readonly DocumentedOrderAdjustment[] = [
    {
        file: "F26345-02",
        category: "Finance review",
        quoteWerksNumber: "5622-F26345-02",
        quoteWerksId: "234627",
        trackerNumber: "F26345-02-P1",
        trackerId: "gsa:75895",
        documentedOn: financeReviewedOn,
        adjustment:
            "Finance confirmed the issued invoice number is 5662-F26345-02. Tracker records invoice 5662.",
        evidence:
            "Finance confirmation received December 30. QuoteWerks order 5622-F26345-02 references agency PO 47QDCC27M1VR6.",
    },
    {
        file: "F26352-12",
        category: "Finance review",
        quoteWerksNumber: "5658-F26352-12",
        quoteWerksId: "235386",
        trackerNumber: "F26352-12-P1",
        trackerId: "gsa:75923",
        documentedOn: financeReviewedOn,
        adjustment:
            "The issued customer invoice is 5658-F26352-12. Tracker records invoice 5685 for the same purchase.",
        evidence:
            "The December 29 accounts receivable invoice shows agency PO 47QDCC27M216F, $351.92 paid, and a $0.00 balance due.",
    },
    {
        file: "Q26296-03",
        category: "Finance review",
        quoteWerksNumber: "8430-Q26296-03",
        quoteWerksId: "233771",
        trackerNumber: "Q26296-03-P1",
        trackerId: "standard:57710",
        documentedOn: financeReviewedOn,
        adjustment:
            "The signed PO supports $1,533.77 pretax and $1,652.63 total. Finance found one PO in the E-file and could not substantiate Tracker’s $7,029.19 pretax.",
        evidence:
            "Signed agency PO 8940-0000019282 and Aviate vendor PO 8430-Q26296-03A. The vendor PO, QuoteWerks order, and Tracker invoice all use 8430. Finance referenced 8340. QuoteWerks shows $1,652.64 total, one cent above the signed PO.",
    },
    {
        file: "G26287-01",
        category: "Finance review",
        quoteWerksNumber: "7251-G26287-01-K9",
        quoteWerksId: "230075",
        trackerNumber: "G26287-01-P9",
        trackerId: "grainger:67513",
        documentedOn: financeReviewedOn,
        adjustment:
            "Finance lists P9 as unbilled. The Finance schedule supplies no billed amount for this release.",
        evidence:
            "December 30 Finance schedule for PO 7760-0000064691. The existing KeepStock release reference documents the purchase identity.",
    },
    ...financeReleases.map(
        ([slot, quoteWerksId, trackerId, subtotal, total]): DocumentedOrderAdjustment => ({
            file: "G26287-01",
            category: "Finance review",
            quoteWerksNumber: `7251-G26287-01-${slot === 15 || slot === 17 ? "K" : "P"}${slot}`,
            quoteWerksId,
            trackerNumber: `G26287-01-P${slot}`,
            trackerId: `grainger:${trackerId}`,
            documentedOn: financeReviewedOn,
            adjustment: `Finance lists P${slot} at ${usd.format(subtotal / 100)} pretax and ${usd.format(total / 100)} total.`,
            evidence:
                "December 30 Finance schedule for PO 7760-0000064691. Both amounts agree with the QuoteWerks order header.",
        }),
    ),
    {
        file: "Q26329-01",
        category: "File reference",
        quoteWerksNumber: "8427-Q26329-01",
        quoteWerksId: "233749",
        trackerNumber: "Q26239-01-P1",
        trackerId: "standard:57661",
        documentedOn,
        adjustment:
            "Invoice 8427 belongs to Caltrans file Q26329-01, purchase P1. Tracker associates it with County of Los Angeles file Q26239-01.",
        evidence:
            "The paid Caltrans invoice names Q26329-01 and shows $257.41 pretax and $285.08 paid.",
    },
    {
        file: "F26103-02",
        category: "Award date",
        quoteWerksNumber: "4965-F26103-02",
        quoteWerksId: "230559",
        trackerNumber: null,
        trackerId: null,
        documentedOn,
        adjustment:
            "The Air Force contract was awarded May 26, 2026. The December QuoteWerks document belongs to the same contract. No Tracker order was found at review.",
        evidence:
            "Contract FA462126P0014 signed by the Air Force contracting officer on May 26 and the matching December invoice for $78,508.56.",
    },
    ...keepStock.map(({ slot, quoteWerksId, trackerId, evidence }): DocumentedOrderAdjustment => ({
        file: "G26287-01",
        category: "Purchase reference",
        quoteWerksNumber: `7251-G26287-01-K${slot}`,
        quoteWerksId,
        trackerNumber: `G26287-01-P${slot}`,
        trackerId: `grainger:${trackerId}`,
        documentedOn,
        adjustment: `QuoteWerks K${slot} and Tracker P${slot} identify the same KeepStock release under buyer PO 7760-0000064691.`,
        evidence,
    })),
    ...followOnReleases.map(({ slot, quoteWerksId, subtotal }): DocumentedOrderAdjustment => ({
        file: "G26287-01",
        category: "Follow-on release",
        quoteWerksNumber: `7251-G26287-01-P${slot}`,
        quoteWerksId,
        trackerNumber: null,
        trackerId: null,
        documentedOn,
        adjustment: `P${slot} is a separate follow-on release under buyer PO 7760-0000064691. No Tracker order was found at review.`,
        evidence: `Agency correspondence identifies release P${slot}. The billed QuoteWerks order shows ${subtotal} pretax.`,
    })),
];
