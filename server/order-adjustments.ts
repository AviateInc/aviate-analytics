export type DocumentedOrderAdjustment = {
    file: string;
    category: "File reference" | "Award date" | "Purchase reference" | "Follow-on release";
    quoteWerksNumber: string;
    quoteWerksId: string;
    trackerNumber: string | null;
    trackerId: string | null;
    documentedOn: string;
    adjustment: string;
    evidence: string;
};

const documentedOn = "2026-12-29";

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
