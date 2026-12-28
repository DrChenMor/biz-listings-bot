"""The agent's records in the Deal desk database, and its files in the database's private storage."""
import os
from datetime import datetime, timezone
from urllib.parse import quote

import httpx

from . import AgentError

BUCKET = "deal-docs"


class Database:
    def __init__(self, url: str, key: str):
        self.http = httpx.Client(base_url=url, timeout=120, headers={"apikey": key, "Authorization": f"Bearer {key}"})

    @classmethod
    def connect(cls) -> "Database":
        url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_KEY")
        if not url or not key:
            raise AgentError("Set SUPABASE_URL and SUPABASE_SERVICE_KEY first.")
        return cls(url, key)

    def rows(self, table: str, **filters) -> list[dict]:
        return _check(self.http.get(f"/rest/v1/{table}", params={"select": "*", **filters})).json()

    def add(self, table: str, row: dict) -> dict:
        return _check(self.http.post(f"/rest/v1/{table}", json=row, headers={"Prefer": "return=representation"})).json()[0]

    def change(self, table: str, row_id: int, **fields) -> None:
        _check(self.http.patch(f"/rest/v1/{table}", params={"id": f"eq.{row_id}"}, json=fields))

    def claim(self, table: str, row_id: int, was: str, **fields) -> bool:
        """Change a row only if its status is still what we think it is. False: someone else got there first."""
        return bool(_check(self.http.patch(f"/rest/v1/{table}", params={"id": f"eq.{row_id}", "status": f"eq.{was}"}, json=fields,
                                           headers={"Prefer": "return=representation"})).json())

    def save(self, table: str, row: dict, key: str) -> None:
        _check(self.http.post(f"/rest/v1/{table}", params={"on_conflict": key}, json=row,
                              headers={"Prefer": "resolution=merge-duplicates,return=minimal"}))

    def upload(self, path: str, data: bytes, content_type: str) -> None:
        _check(self.http.post(f"/storage/v1/object/{BUCKET}/{quote(path)}", content=data,
                              headers={"Content-Type": content_type, "x-upsert": "true"}))

    def download(self, path: str) -> bytes:
        return _check(self.http.get(f"/storage/v1/object/{BUCKET}/{quote(path)}")).content

    def patch(self, table: str, filters: dict, fields: dict) -> None:
        _check(self.http.patch(f"/rest/v1/{table}", params=filters, json=fields))

    def remove(self, table: str, **filters) -> None:
        _check(self.http.delete(f"/rest/v1/{table}", params=filters))

    def log(self, business_id: str, text: str, agent: str | None = None, story: str | None = None,
            title: str | None = None, state: str = "done") -> None:
        """One step in the business's history. With a story (mail:<id>, task:<id>, enquiry:<id>) the desk shows it as
        one step of that story: done, working, waiting (for Tom) or stuck."""
        row = {"business_id": business_id, "who": "Agent", "text": text}
        if agent or story:
            row.update(agent=agent, story=story, story_title=title, state=state)
        self.add("activity", row)

    def run_log(self, agent: str, text: str, ok: bool = True, detail: str | None = None) -> None:
        """One line a run for each agent, whether or not it changed a deal: what it did, or that it broke and where.
        Maia reads these to see who's healthy; the Agents tab shows when each one last looked. Never breaks a run."""
        try:
            self.add("app_log", {"who": agent, "kind": "run" if ok else "error", "what": f"{agent}: {text}"[:300],
                                 "detail": (detail or "")[:2000] or None, "path": "agent"})
        except Exception:  # noqa: BLE001 - the log is for finding problems; it must never become one
            pass

    def set_status(self, enquiry: dict, status: str, detail: str = "", story: str | None = None, agent: str | None = None,
                   title: str | None = None, **fields) -> None:
        """Move an enquiry on, and record it in the business's history."""
        now = datetime.now(timezone.utc).isoformat()
        self.change("enquiries", enquiry["id"], status=status, detail=detail, updated_at=now, **fields)
        enquiry.update(status=status, detail=detail)
        words = {"Queued": "Waiting for the next send", "Sending": "Filling in the listing's form", "Sent": "Sent",
                 "Needs you": "Needs you", "Stopped": "Stopped"}.get(status, status)
        state = {"Queued": "working", "Sending": "working", "Needs you": "waiting", "Stopped": "stuck"}.get(status, "done")
        which = f"Follow-up {enquiry['follow_ups']}" if enquiry.get("follow_ups") else "First enquiry"
        if story:  # another agent moved it on, as a step of its own story
            self.log(enquiry["business_id"], detail or words, agent=agent, story=story, title=title)
            return
        self.log(enquiry["business_id"], f"{words}: {detail}" if detail else words, agent="Sender",
                 story=f"enquiry:{enquiry['id']}:{enquiry.get('follow_ups') or 0}", title=which, state=state)


def _check(response: httpx.Response) -> httpx.Response:
    if response.status_code >= 300:
        raise AgentError(f"The database refused that (HTTP {response.status_code}): {response.text[:300]}")
    return response
