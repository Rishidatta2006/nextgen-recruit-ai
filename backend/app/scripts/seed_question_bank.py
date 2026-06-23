"""
scripts/seed_question_bank.py
-------------------------------
Seeds examdatabase.question_bank with approved MCQ questions for:
  - Python, Backend, FastAPI, Django, Flask
  - REST API, HTTP, Authentication
  - SQL / Database
  - System Design, Scalability, Docker, Git
  - Data Structures
  - HTML, CSS, JavaScript, React, UI/UX

Run from backend/ directory:
    python -m app.scripts.seed_question_bank
    OR
    python app/scripts/seed_question_bank.py
"""

import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.exam_database import ExamSessionLocal, ExamBase, exam_engine
from app.models.question_bank import QuestionBank, DifficultyLevel, QuestionType, ValidationStatus

ExamBase.metadata.create_all(bind=exam_engine)


def _q(text, skill, diff, opt_a, opt_b, opt_c, opt_d, correct, topic=None):
    return QuestionBank(
        question_text=text,
        skill_tag=skill,
        difficulty_level=DifficultyLevel[diff],
        question_type=QuestionType.MCQ,
        option_a=opt_a, option_b=opt_b, option_c=opt_c, option_d=opt_d,
        correct_answer=correct,
        validation_status=ValidationStatus.approved,
        topic=topic or skill,
    )


QUESTIONS = [
    # ── PYTHON — EASY ─────────────────────────────────────────────────────────
    _q("What is the output of `type([])` in Python?",
       "python","easy","<class 'list'>","<class 'array'>","<class 'tuple'>","<class 'set'>","A"),
    _q("Which keyword is used to define a function in Python?",
       "python","easy","func","define","def","function","C"),
    _q("What does `len('hello')` return?",
       "python","easy","4","5","6","Error","B"),
    _q("Which of the following is immutable in Python?",
       "python","easy","list","dict","set","tuple","D"),
    _q("What symbol is used for single-line comments in Python?",
       "python","easy","//","--","#","/*","C"),

    # ── PYTHON — MEDIUM ───────────────────────────────────────────────────────
    _q("What does the `*args` parameter allow in a Python function?",
       "python","medium","Only keyword arguments","A variable number of positional arguments",
       "Only two arguments","A fixed number of arguments","B"),
    _q("Which built-in function returns an iterator of (index, value) pairs?",
       "python","medium","zip()","map()","enumerate()","iter()","C"),
    _q("What is the difference between `deepcopy` and `copy` in Python?",
       "python","medium",
       "No difference","deepcopy copies nested objects recursively; copy is shallow",
       "copy is faster but deepcopy is safer","deepcopy only works on lists","B"),
    _q("What does `@staticmethod` do in Python?",
       "python","medium",
       "Makes method private","Defines method that doesn't receive class or instance",
       "Caches method results","Enforces type checking","B"),
    _q("What is a Python generator?",
       "python","medium",
       "A function that returns a list","A class for creating objects",
       "A function that yields values lazily using `yield`","A decorator","C"),

    # ── PYTHON — HARD ─────────────────────────────────────────────────────────
    _q("What is the time complexity of dictionary lookup in Python (average case)?",
       "python","hard","O(n)","O(log n)","O(1)","O(n²)","C"),
    _q("What does the Global Interpreter Lock (GIL) do in CPython?",
       "python","hard",
       "Prevents memory leaks","Allows only one thread to execute Python bytecode at a time",
       "Speeds up multi-threading","Enables multiprocessing","B"),

    # ── REST API — EASY ───────────────────────────────────────────────────────
    _q("Which HTTP method is used to retrieve a resource?",
       "rest api","easy","POST","PUT","GET","DELETE","C"),
    _q("What HTTP status code means 'Not Found'?",
       "rest api","easy","200","201","400","404","D"),
    _q("What does REST stand for?",
       "rest api","easy",
       "Remote Execution Service Transfer",
       "Representational State Transfer",
       "Resource Endpoint Syntax Tokenizer",
       "Rapid Exchange of Structured Text","B"),

    # ── REST API — MEDIUM ─────────────────────────────────────────────────────
    _q("What HTTP status code should a POST request return when a resource is created?",
       "rest api","medium","200 OK","201 Created","204 No Content","301 Moved","B"),
    _q("Which HTTP method is idempotent AND used to update a full resource?",
       "rest api","medium","POST","PATCH","PUT","DELETE","C"),
    _q("What is the purpose of an HTTP Authorization header?",
       "rest api","medium",
       "Caches response","Sends authentication credentials to the server",
       "Specifies content type","Controls CORS","B"),
    _q("What does CORS stand for?",
       "rest api","medium",
       "Cross-Origin Resource Sharing","Client-Origin Request Syntax",
       "Content-Order Response Service","Cross-Object Reference System","A"),

    # ── REST API — HARD ───────────────────────────────────────────────────────
    _q("What is idempotency in REST APIs?",
       "rest api","hard",
       "Every call returns the same data","Multiple identical requests produce the same result as one",
       "API never throws errors","Requests are cached","B"),
    _q("Which approach best handles API versioning?",
       "rest api","hard",
       "Never version APIs","Embed version in URL path (e.g. /api/v1/) or Accept header",
       "Use query strings only","Change the domain per version","B"),

    # ── SQL — EASY ────────────────────────────────────────────────────────────
    _q("Which SQL command retrieves data from a table?",
       "sql","easy","INSERT","UPDATE","SELECT","DELETE","C"),
    _q("Which clause filters rows in a SELECT statement?",
       "sql","easy","ORDER BY","GROUP BY","WHERE","HAVING","C"),
    _q("What does PRIMARY KEY enforce?",
       "sql","easy","Allows NULL values","Allows duplicate values",
       "Uniqueness and non-null","Only uniqueness","C"),

    # ── SQL — MEDIUM ──────────────────────────────────────────────────────────
    _q("What is the difference between INNER JOIN and LEFT JOIN?",
       "sql","medium",
       "No difference","INNER JOIN returns only matching rows; LEFT JOIN returns all rows from left table",
       "LEFT JOIN is faster","INNER JOIN includes NULLs","B"),
    _q("What does the HAVING clause do in SQL?",
       "sql","medium",
       "Filters rows before grouping","Filters groups after GROUP BY",
       "Sorts results","Joins two tables","B"),
    _q("What is database indexing used for?",
       "sql","medium",
       "Encrypting data","Speeding up data retrieval","Compressing tables","Deleting duplicates","B"),

    # ── SQL — HARD ────────────────────────────────────────────────────────────
    _q("What is the difference between TRUNCATE and DELETE in SQL?",
       "sql","hard",
       "No difference",
       "TRUNCATE removes all rows without logging each row; DELETE logs each row and can be rolled back",
       "DELETE is faster","TRUNCATE supports WHERE clause","B"),
    _q("What is a database transaction's ACID property 'Isolation' about?",
       "sql","hard",
       "Data is encrypted","Concurrent transactions don't see each other's uncommitted changes",
       "Data persists after crash","All operations succeed or none do","B"),

    # ── FASTAPI — EASY ────────────────────────────────────────────────────────
    _q("What decorator registers a GET endpoint in FastAPI?",
       "fastapi","easy","@app.get()","@router.fetch()","@endpoint.get()","@http.get()","A"),
    _q("What does FastAPI use for automatic API documentation?",
       "fastapi","easy","Sphinx","Swagger UI / OpenAPI","Postman","ReDoc only","B"),

    # ── FASTAPI — MEDIUM ──────────────────────────────────────────────────────
    _q("How does FastAPI perform request body validation?",
       "fastapi","medium",
       "Manual if/else checks","Using Pydantic models","Using Django forms","With marshmallow","B"),
    _q("What is a FastAPI Dependency (Depends)?",
       "fastapi","medium",
       "A Python package","A reusable injectable function for shared logic like auth/DB",
       "A background task","A middleware","B"),

    # ── FASTAPI — HARD ────────────────────────────────────────────────────────
    _q("How do you run background tasks in FastAPI without blocking the response?",
       "fastapi","hard",
       "Use threading.Thread","Use BackgroundTasks parameter and add_task()",
       "Use asyncio.sleep()","Use celery only","B"),

    # ── BACKEND — MEDIUM ──────────────────────────────────────────────────────
    _q("What is the purpose of middleware in a backend application?",
       "backend","medium",
       "To store data","To process requests/responses globally (auth, logging, CORS)",
       "To render HTML","To manage databases","B"),
    _q("What is connection pooling in backend services?",
       "backend","medium",
       "Storing passwords","Reusing database connections to reduce overhead",
       "Load balancing","Caching responses","B"),
    _q("What is the purpose of environment variables in backend apps?",
       "backend","medium",
       "Speed up the app","Externalize config like DB URLs and secrets from code",
       "Store user data","Manage routes","B"),

    # ── BACKEND — HARD ────────────────────────────────────────────────────────
    _q("What is the difference between horizontal and vertical scaling?",
       "backend","hard",
       "No difference",
       "Horizontal adds more machines; vertical adds more resources to one machine",
       "Horizontal is always better","Vertical is for databases only","B"),
    _q("What is a race condition in concurrent backend systems?",
       "backend","hard",
       "Server running too fast","Two processes access shared data simultaneously causing unexpected results",
       "A database deadlock","A network timeout","B"),

    # ── SYSTEM DESIGN — MEDIUM ────────────────────────────────────────────────
    _q("What is a load balancer used for?",
       "system design","medium",
       "Compressing data","Distributing incoming traffic across multiple servers",
       "Encrypting traffic","Caching static files","B"),
    _q("What is caching and why is it used?",
       "system design","medium",
       "Deleting old data","Storing frequently accessed data in fast storage to reduce latency",
       "Backing up databases","Compressing responses","B"),

    # ── SYSTEM DESIGN — HARD ─────────────────────────────────────────────────
    _q("What is the CAP theorem?",
       "system design","hard",
       "A security theorem","States a distributed system can only guarantee 2 of: Consistency, Availability, Partition tolerance",
       "A caching strategy","A database indexing rule","B"),
    _q("What is an API Gateway?",
       "system design","hard",
       "A database proxy","A server that acts as entry point for all client requests, handling auth/routing/rate limiting",
       "A load balancer","A DNS server","B"),

    # ── AUTHENTICATION — MEDIUM ───────────────────────────────────────────────
    _q("What does JWT stand for?",
       "authentication","medium","Java Web Token","JSON Web Token","JavaScript Web Transaction","JSON Web Transfer","B"),
    _q("Where should JWT tokens be stored securely in a browser?",
       "authentication","medium",
       "localStorage (always)","In URL query strings","HttpOnly cookies","Session storage only","C"),

    # ── AUTHENTICATION — HARD ────────────────────────────────────────────────
    _q("What is the difference between authentication and authorization?",
       "authentication","hard",
       "No difference",
       "Authentication verifies who you are; authorization determines what you can do",
       "Authorization happens first","Authentication checks permissions","B"),

    # ── DATA STRUCTURES — EASY ───────────────────────────────────────────────
    _q("What is the time complexity of accessing an element by index in an array?",
       "data structures","easy","O(n)","O(log n)","O(1)","O(n²)","C"),
    _q("Which data structure follows LIFO (Last In, First Out)?",
       "data structures","easy","Queue","Stack","Linked List","Tree","B"),

    # ── DATA STRUCTURES — MEDIUM ─────────────────────────────────────────────
    _q("What is the time complexity of binary search?",
       "data structures","medium","O(n)","O(n²)","O(log n)","O(1)","C"),
    _q("When would you use a hash table instead of a sorted array?",
       "data structures","medium",
       "When data must be ordered","When O(1) average lookup is more important than ordering",
       "For small datasets only","When memory is limited","B"),

    # ── DATA STRUCTURES — HARD ───────────────────────────────────────────────
    _q("What is the worst-case time complexity of quicksort?",
       "data structures","hard","O(n log n)","O(n)","O(n²)","O(log n)","C"),

    # ── GIT — EASY ────────────────────────────────────────────────────────────
    _q("Which command creates a new branch in Git?",
       "git","easy","git new branch","git branch <name>","git create <name>","git init branch","B"),
    _q("What does `git commit -m` do?",
       "git","easy","Merges branches","Saves staged changes with a message","Pushes to remote","Deletes files","B"),

    # ── GIT — MEDIUM ─────────────────────────────────────────────────────────
    _q("What is the difference between `git merge` and `git rebase`?",
       "git","medium",
       "No difference",
       "merge creates a merge commit; rebase replays commits on top of another branch for a linear history",
       "rebase is always safer","merge rewrites history","B"),
    _q("What does `git stash` do?",
       "git","medium",
       "Deletes uncommitted changes","Temporarily saves uncommitted changes to a stack",
       "Pushes to remote","Creates a tag","B"),

    # ── DOCKER — MEDIUM ───────────────────────────────────────────────────────
    _q("What is the purpose of a Dockerfile?",
       "docker","medium",
       "Manages database schemas","Defines instructions to build a Docker image",
       "Stores environment variables","Runs containers in production","B"),
    _q("What is the difference between a Docker image and a container?",
       "docker","medium",
       "No difference","Image is a read-only blueprint; container is a running instance of an image",
       "Container is stored on disk","Image runs the app","B"),

    # ── DEBUGGING — MEDIUM ────────────────────────────────────────────────────
    _q("What is a stack trace used for in debugging?",
       "debugging","medium",
       "Shows memory usage","Shows the sequence of function calls leading to an error",
       "Displays network logs","Lists all variables","B"),
    _q("What does a 500 Internal Server Error indicate?",
       "debugging","medium",
       "Client-side error","The server encountered an unexpected condition",
       "Authentication failure","Resource not found","B"),

    # ── HTML — EASY ───────────────────────────────────────────────────────────
    _q("What does HTML stand for?",
       "html","easy",
       "HyperText Markup Language","HighText Marking Layout",
       "HyperTransfer Markup Links","HyperText Making Language","A"),
    _q("Which HTML tag defines the largest heading?",
       "html","easy","<h6>","<heading>","<h1>","<head>","C"),
    _q("What is the correct HTML element for inserting a line break?",
       "html","easy","<break>","<lb>","<br>","<line>","C"),

    # ── HTML — MEDIUM ─────────────────────────────────────────────────────────
    _q("What is the purpose of the `alt` attribute in an `<img>` tag?",
       "html","medium",
       "Adds border","Provides alternative text for screen readers and when image fails",
       "Sets image size","Links to another page","B"),
    _q("What does semantic HTML mean?",
       "html","medium",
       "HTML with CSS","Using tags that convey meaning (e.g. <article>, <nav>, <section>)",
       "Minified HTML","HTML without JavaScript","B"),

    # ── CSS — EASY ────────────────────────────────────────────────────────────
    _q("Which CSS property changes the text color?",
       "css","easy","font-color","text-color","color","foreground","C"),
    _q("What does `display: flex` do?",
       "css","easy","Hides element","Makes element block-level","Enables Flexbox layout","Adds animation","C"),

    # ── CSS — MEDIUM ──────────────────────────────────────────────────────────
    _q("What is the CSS Box Model?",
       "css","medium",
       "A 3D transform property",
       "Content + Padding + Border + Margin that make up element layout",
       "A grid system","A color model","B"),
    _q("What is the difference between `position: absolute` and `position: relative`?",
       "css","medium",
       "No difference",
       "Relative offsets from normal position; absolute positions relative to nearest positioned ancestor",
       "Absolute is always top-left","Relative removes element from flow","B"),

    # ── CSS — HARD ────────────────────────────────────────────────────────────
    _q("What is CSS specificity?",
       "css","hard",
       "Number of CSS rules","Algorithm determining which CSS rule applies when multiple rules match",
       "CSS file load order","Number of selectors","B"),

    # ── JAVASCRIPT — EASY ────────────────────────────────────────────────────
    _q("Which keyword declares a block-scoped variable in JavaScript?",
       "javascript","easy","var","let","const","all of above","B"),
    _q("What does `===` check in JavaScript?",
       "javascript","easy","Only value","Only type","Both value and type (strict equality)","Reference equality","C"),
    _q("What does `console.log()` do?",
       "javascript","easy","Saves to file","Sends to server","Prints to browser console","Creates alert","C"),

    # ── JAVASCRIPT — MEDIUM ──────────────────────────────────────────────────
    _q("What is a JavaScript Promise?",
       "javascript","medium",
       "A variable type","An object representing eventual completion or failure of an async operation",
       "A loop construct","A class","B"),
    _q("What does the `async/await` syntax do in JavaScript?",
       "javascript","medium",
       "Makes code synchronous","Simplifies working with Promises using synchronous-like syntax",
       "Creates new threads","Cancels async operations","B"),
    _q("What is event bubbling in JavaScript?",
       "javascript","medium",
       "Creating custom events","Event propagating from target element up through DOM to root",
       "Async event handling","Preventing default actions","B"),

    # ── JAVASCRIPT — HARD ────────────────────────────────────────────────────
    _q("What is the JavaScript event loop?",
       "javascript","hard",
       "A for loop construct",
       "Mechanism that processes the call stack and task queue to enable non-blocking async execution",
       "A built-in iterator","A DOM rendering cycle","B"),
    _q("What is closure in JavaScript?",
       "javascript","hard",
       "A way to close browser","A function that remembers variables from its outer scope even after outer function returns",
       "A module pattern","An error handling technique","B"),

    # ── REACT — EASY ─────────────────────────────────────────────────────────
    _q("What is JSX in React?",
       "react","easy",
       "A database query language","JavaScript XML — a syntax extension allowing HTML-like code in JS",
       "A CSS framework","A testing library","B"),
    _q("What does `useState` return in React?",
       "react","easy",
       "Only the state value","Only the setter function",
       "An array: [currentState, setterFunction]","A Promise","C"),

    # ── REACT — MEDIUM ───────────────────────────────────────────────────────
    _q("What is the purpose of `useEffect` in React?",
       "react","medium",
       "Manages state","Handles side effects like API calls, subscriptions, and DOM updates",
       "Renders components","Creates context","B"),
    _q("What is prop drilling in React?",
       "react","medium",
       "A performance optimization","Passing props through many intermediate components that don't use them",
       "A testing pattern","Using the Context API","B"),
    _q("What is the virtual DOM in React?",
       "react","medium",
       "A server-side DOM","A lightweight in-memory representation of the real DOM for efficient updates",
       "A CSS framework","A database","B"),

    # ── REACT — HARD ─────────────────────────────────────────────────────────
    _q("What is the difference between `useMemo` and `useCallback`?",
       "react","hard",
       "No difference",
       "useMemo memoizes a computed value; useCallback memoizes a function reference",
       "useCallback is for async","useMemo is for effects","B"),

    # ── UI/UX — EASY ─────────────────────────────────────────────────────────
    _q("What does responsive design mean?",
       "ui/ux","easy",
       "Site responds to user input","Layout adapts to different screen sizes and devices",
       "Fast loading pages","Mobile-only design","B"),
    _q("What is a wireframe in UI/UX design?",
       "ui/ux","easy",
       "A CSS framework","A low-fidelity structural blueprint of a page layout",
       "A color scheme","A prototype","B"),

    # ── UI/UX — MEDIUM ───────────────────────────────────────────────────────
    _q("What does WCAG stand for in web accessibility?",
       "accessibility","medium",
       "Web Content Accessibility Guidelines","Web Code Automation Generator",
       "Web Component Alignment Guide","Web CSS Animation Graph","A"),
    _q("What is the purpose of ARIA attributes in HTML?",
       "accessibility","medium",
       "Add animations","Provide semantic information to assistive technologies like screen readers",
       "Style elements","Control JavaScript events","B"),

    # ── UI/UX — HARD ─────────────────────────────────────────────────────────
    _q("What is the difference between UX and UI design?",
       "ui/ux","hard",
       "No difference",
       "UX focuses on user experience, flows and usability; UI focuses on visual design and interface elements",
       "UI is for mobile only","UX is only about colors","B"),
]


def seed():
    db = ExamSessionLocal()
    try:
        existing = db.query(QuestionBank).count()
        print(f"[SEED] question_bank currently has {existing} questions.")

        # Check which skill_tags already have approved questions
        from sqlalchemy import func
        existing_tags = {
            row[0].lower()
            for row in db.query(QuestionBank.skill_tag).filter(
                QuestionBank.validation_status == ValidationStatus.approved
            ).all()
        }
        print(f"[SEED] Existing skill_tags: {sorted(existing_tags)}")

        # Filter to only questions whose skill_tag is NOT already covered
        new_questions = [
            q for q in QUESTIONS
            if q.skill_tag.lower() not in existing_tags
        ]
        if not new_questions:
            print("[SEED] All skill_tags already seeded. Nothing to add.")
            return
        print(f"[SEED] Adding {len(new_questions)} questions for new skill_tags…")

        print(f"[SEED] Inserting {len(new_questions)} questions into question_bank…")
        db.bulk_save_objects(new_questions)
        db.commit()

        total = db.query(QuestionBank).count()
        print(f"[SEED] Done — total questions in DB: {total}")

        # Verify by skill
        from sqlalchemy import func
        counts = (
            db.query(QuestionBank.skill_tag, func.count(QuestionBank.question_id))
            .filter(QuestionBank.validation_status == ValidationStatus.approved)
            .group_by(QuestionBank.skill_tag)
            .all()
        )
        print("\n[SEED] Questions per skill_tag:")
        for tag, cnt in sorted(counts):
            print(f"       {tag}: {cnt}")

    except Exception as e:
        db.rollback()
        import traceback; traceback.print_exc()
        print(f"[SEED] ERROR: {e}")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
