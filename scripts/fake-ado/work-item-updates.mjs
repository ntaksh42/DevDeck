// What the fake server does when the app edits a work item: a JSON Patch with
// field and relation changes, as Azure DevOps takes it.

const ASSIGNED_TO = "System.AssignedTo";

/** People whose name or account contains `query`. */
export function findPeople(people, query) {
  const term = (query ?? "").trim().toLowerCase();
  if (!term) return [];
  return people.filter(({ displayName, uniqueName }) => [displayName, uniqueName].some((value) => value.toLowerCase().includes(term)));
}

/** The person written as `Name <account>`, an account or a name. */
function personOf(people, value) {
  const text = String(value).trim().toLowerCase();
  const account = /<([^>]+)>$/.exec(text)?.[1] ?? text;
  return people.find((person) => person.uniqueName.toLowerCase() === account)
    ?? people.find((person) => person.displayName.toLowerCase() === text);
}

const refuse = (status, message) => ({ status, body: { message } });

/**
 * Applies `operations` to `item` in one revision made by `me`, or changes
 * nothing and returns the error response when one of them is not possible.
 */
export function applyWorkItemPatch(item, operations, { me, users }) {
  if (!Array.isArray(operations) || operations.length === 0) return refuse(400, "You must pass a valid patch document in the body of the request.");
  const rev = item.rev ?? 1;
  const fields = { ...item.fields };
  const relations = [...(item.relations ?? [])];
  const changes = {};
  for (const { op, path = "", value } of operations) {
    const name = /^\/fields\/(.+)$/.exec(path)?.[1];
    const relation = /^\/relations\/(-|\d+)$/.exec(path)?.[1];
    if (op === "test" && path === "/rev") {
      if (value !== rev) return refuse(412, `VS403351: Test Operation for path /rev failed: ${value} is not the current revision ${rev}.`);
    } else if (name && ["add", "replace", "remove"].includes(op)) {
      let next = op === "remove" || value === "" ? undefined : value;
      if (name === ASSIGNED_TO && next !== undefined) {
        next = personOf(users, next);
        if (!next) return refuse(400, `The identity value '${value}' for field 'Assigned To' is an unknown identity.`);
      }
      changes[name] = { oldValue: item.fields[name], newValue: next };
      if (next === undefined) delete fields[name];
      else fields[name] = next;
    } else if (relation === "-" && op === "add") {
      relations.push(value);
    } else if (relation && op === "remove" && relations[Number(relation)]) {
      relations.splice(Number(relation), 1);
    } else {
      return refuse(400, `The fake server cannot apply ${op} ${path}.`);
    }
  }
  const now = new Date().toISOString();
  item.fields = { ...fields, "System.ChangedDate": now, "System.ChangedBy": me };
  item.relations = relations;
  item.rev = rev + 1;
  item.updates = [...(item.updates ?? []), { id: item.rev, rev: item.rev, revisedBy: me, revisedDate: now, fields: changes }];
  return null;
}
