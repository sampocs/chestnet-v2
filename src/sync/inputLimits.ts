// Input limits that mirror the server's push validation (server/chestnut_api/sync.py). The server rejects
// a longer name or a larger integer, and the engine then drops the entry, so the edit would be lost
// silently. Keep the inputs within these so a rejection can't happen.
export const MAX_NAME_LENGTH = 200;
// Dollar amounts and budgets are whole numbers; 9 digits stays far below the server's 2**53 - 1 cap.
export const MAX_AMOUNT_DIGITS = 9;
