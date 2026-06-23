from app.database import engine
from sqlalchemy import text

with engine.connect() as conn:
    conn.execute(text("DROP TABLE IF EXISTS results;"))
    conn.commit()

print("Dropped old 'results' table successfully. Restarting the server will recreate it with the new schema.")
