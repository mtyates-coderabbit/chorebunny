from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

from app.config import settings


@pytest.mark.parametrize("has_achievements", [False, True])
def test_upgrade_preserves_goals_from_shared_revision(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, has_achievements: bool
) -> None:
    url = f"sqlite:///{tmp_path / 'legacy-goals.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "b8c9d0e1f2a3" if has_achievements else "a7b8c9d0e1f2")

    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            # Recreate the schema left by the original goals migration.
            connection.execute(text("""
                CREATE TABLE goals (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    child_id INTEGER NOT NULL REFERENCES children(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    target_dollars REAL NOT NULL CHECK (target_dollars > 0),
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    completed_at DATETIME
                )
            """))
            connection.execute(text("INSERT INTO children (id, name) VALUES (1, 'Alice')"))
            connection.execute(text("""
                INSERT INTO goals (id, child_id, name, target_dollars, completed_at)
                VALUES (7, 1, 'Saved goal', 20, '2026-11-01 12:00:00')
            """))
            if has_achievements:
                connection.execute(text("""
                    INSERT INTO achievements (id, key, name, description, icon, criteria_type, threshold)
                    VALUES (41, 'first_chore', 'First Chore', 'Existing description', 'badge', 'chores', 1)
                """))
                connection.execute(text("""
                    INSERT INTO child_achievements (child_id, achievement_id, unlocked_at)
                    VALUES (1, 41, '2026-11-01 12:00:00')
                """))
        if not has_achievements:
            command.stamp(config, "b8c9d0e1f2a3")

        command.upgrade(config, "head")
        command.upgrade(config, "head")

        with engine.connect() as connection:
            assert MigrationContext.configure(connection).get_current_revision() == (
                ScriptDirectory.from_config(config).get_current_head()
            )
            assert connection.execute(text("""
                SELECT id, child_id, name, target_dollars, completed_at FROM goals
            """)).one() == (7, 1, "Saved goal", 20.0, "2026-11-01 12:00:00")
            assert connection.execute(text("SELECT count(*) FROM achievements")).scalar_one() == 6
            unlocks = connection.execute(text("SELECT child_id, achievement_id FROM child_achievements")).all()
            assert unlocks == ([(1, 41)] if has_achievements else [])
            schema = inspect(connection)
            assert schema.has_table("push_subscriptions")
            assert "ix_task_completions_child_date_task" in {
                index["name"] for index in schema.get_indexes("task_completions")
            }
    finally:
        engine.dispose()
