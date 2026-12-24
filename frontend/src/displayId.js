// Ids the server generates are 32 hex characters; a user can also choose their own.
export const isGeneratedId = (id) => /^[0-9a-f]{32}$/.test(id)

// Label for a customer's id (display only; the API still uses the full id). A chosen
// id is shown as typed. A generated one is shortened: 8 hex characters give 4 billion
// labels, so two customers sharing one is very unlikely.
export const displayId = (id) => (isGeneratedId(id) ? `CUST-${id.slice(0, 8).toUpperCase()}` : id)
