import { text } from "node:stream/consumers";
import { z } from "zod";
import { pool } from "../db/client";

import { stageTrackerSnapshot } from "./tracker-snapshot";

try {
    const counts = await stageTrackerSnapshot(JSON.parse(await text(process.stdin)));
    console.log(
        `Tracker import complete. ${counts?.quotes} quotes and ${counts?.orders} orders staged.`,
    );
} catch (error) {
    if (error instanceof z.ZodError) {
        const fields = error.issues
            .slice(0, 5)
            .map((issue) => issue.path.join("."))
            .join(", ");
        console.error(`Invalid Tracker snapshot fields: ${fields}.`);
    } else if (error instanceof SyntaxError) {
        console.error("Tracker snapshot input is incomplete or invalid JSON.");
    } else {
        console.error("Could not stage the Tracker snapshot.");
    }
    process.exitCode = 1;
} finally {
    await pool.end();
}
