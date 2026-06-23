import os
import sys

# Add project root to python path to import app modules
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.exam_database import ExamSessionLocal
from app.models.coding_question import CodingQuestion

def seed_db():
    from generate_sql_part1 import questions as q1
    from generate_sql_part2 import questions as q2
    from generate_sql_part3 import questions as q3

    all_questions = q1 + q2 + q3
    db = ExamSessionLocal()

    for q in all_questions:
        new_q = CodingQuestion(
            title=q["title"],
            description=q["description"],
            difficulty=q["difficulty"],
            input_format=q.get("input_format"),
            output_format=q.get("output_format"),
            constraints=q.get("constraints"),
            sample_input=q.get("sample_input"),
            sample_output=q.get("sample_output"),
            hidden_test_cases=q.get("hidden_test_cases"),
            time_limit=q.get("time_limit", 1.0)
        )
        db.add(new_q)
    
    db.commit()
    db.close()
    print(f"Successfully inserted {len(all_questions)} questions into examdatabase.coding_questions!")

if __name__ == "__main__":
    seed_db()
