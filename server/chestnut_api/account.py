"""Account deletion."""

import sqlite3
from typing import Annotated

import fastapi
from fastapi import Depends

from chestnut_api import auth, db

router = fastapi.APIRouter()


@router.delete("/account", status_code=204)
def delete_account_route(
    user_id: Annotated[str, Depends(auth.current_user_id)],
    connection: Annotated[sqlite3.Connection, Depends(db.request_connection)],
) -> None:
    delete_account(connection, user_id=user_id)


def delete_account(connection: sqlite3.Connection, user_id: str) -> None:
    """Delete the user and everything they own, in one transaction."""

    # Every table references users(id) ON DELETE CASCADE (foreign_keys is on for the connection), so this
    # also removes their purchases, week budgets, settings and sessions.
    with db.transaction(connection):
        connection.execute("DELETE FROM users WHERE id = ?", (user_id,))
