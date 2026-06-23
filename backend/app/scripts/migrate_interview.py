import pymysql

# Update the connection parameters as needed based on your setup.
connection = pymysql.connect(
    host='localhost',
    user='root',
    password='4801',
    database='hiringdatabase',
    cursorclass=pymysql.cursors.DictCursor
)

try:
    with connection.cursor() as cursor:
        try:
            cursor.execute("ALTER TABLE interviews ADD COLUMN decision VARCHAR(50) NULL;")
            print("Added column 'decision'.")
        except Exception as e:
            print(f"Skipping decision: {e}")

        try:
            cursor.execute("ALTER TABLE interviews ADD COLUMN feedback TEXT NULL;")
            print("Added column 'feedback'.")
        except Exception as e:
            print(f"Skipping feedback: {e}")

    connection.commit()
finally:
    connection.close()
