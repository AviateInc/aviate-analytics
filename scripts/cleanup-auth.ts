import { pool } from "../db/client";
import { cleanupAuthState } from "../server/auth/backchannel";

try {
    const { sessions, events } = await cleanupAuthState();
    console.log(`Removed ${sessions} expired sessions and ${events} expired logout receipts.`);
} finally {
    await pool.end();
}
