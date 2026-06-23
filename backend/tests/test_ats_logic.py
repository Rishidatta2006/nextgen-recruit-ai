import sys
import os

# Add the parent directory to sys.path to allow importing from 'app'
current_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = os.path.dirname(current_dir)
if parent_dir not in sys.path:
    sys.path.append(parent_dir)

try:
    from app.ml.embed import embed, cosine_similarity
    from app.services.ats_service import _compute_composite_score
    print("Successfully imported ATS modules.")
except ImportError as e:
    print(f"Import Error: {e}")
    sys.exit(1)

def test_logic():
    print("\n--- Testing Similarity Logic ---")
    
    resumes = [
        "Certified Python Developer with experience in FastAPI, SQLAlchemy, and MySQL.",
        "Experienced accountant with knowledge of tax laws and financial auditing.",
        "Junior Web Developer familiar with HTML, CSS, and basic JavaScript."
    ]
    
    job_description = "We are looking for a Backend Engineer proficient in Python and FastAPI. Experience with SQL databases like MySQL is a plus."
    
    vec_job = embed(job_description)
    
    for i, resume in enumerate(resumes):
        vec_resume = embed(resume)
        score = cosine_similarity(vec_resume, vec_job)
        print(f"Resume {i+1} Score: {score:.4f}")
        
    print("\n--- Testing Done ---")

if __name__ == "__main__":
    test_logic()
