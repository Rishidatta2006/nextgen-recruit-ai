import json
import os

def json_escape(obj):
    return json.dumps(obj).replace("'", "''")

def create_insert(q):
    return f"""('{q["title"]}', '{q["description"].replace("'", "''")}', '{q["difficulty"]}', 
'{q.get("input_format", "").replace("'", "''")}', '{q.get("output_format", "").replace("'", "''")}', 
'{q.get("constraints", "").replace("'", "''")}', '{q.get("sample_input", "").replace("'", "''")}', 
'{q.get("sample_output", "").replace("'", "''")}', '{json_escape(q["hidden_test_cases"])}', {q.get("time_limit", 1.0)})"""

questions = []

# --- 15 MEDIUM QUESTIONS ---
questions.append({
    "title": "Meeting Rooms Scheduling",
    "description": "Given an array of meeting time intervals consisting of start and end times [[s1,e1],[s2,e2],...], find the minimum number of conference rooms required.",
    "difficulty": "medium",
    "input_format": "Line 1: N (intervals)\\nLine 2..N+1: Space separated start end",
    "output_format": "Integer number of rooms",
    "constraints": "0 <= N <= 10^4, 0 <= start < end <= 10^6",
    "sample_input": "3\n0 30\n5 10\n15 20",
    "sample_output": "2",
    "hidden_test_cases": [
        {"input": "3\n0 30\n5 10\n15 20", "expected_output": "2"},
        {"input": "2\n7 10\n2 4", "expected_output": "1"},
        {"input": "5\n2 15\n36 45\n9 29\n16 23\n4 9", "expected_output": "2"},
        {"input": "1\n0 1", "expected_output": "1"},
        {"input": "0", "expected_output": "0"}
    ]
})

questions.append({
    "title": "Continuous Deployments",
    "description": "Given an array of server IDs that were successfully deployed to, check if you can find exactly 'K' continuous instances of deployment success without failure.",
    "difficulty": "medium",
    "input_format": "Array of 0 (fail) and 1 (success) separated by comma. \\nLine 2: Target K",
    "output_format": "True or False",
    "constraints": "Length up to 10^5. Output boolean strings.",
    "sample_input": "0,1,1,1,0,1\n3",
    "sample_output": "True",
    "hidden_test_cases": [
        {"input": "0,1,1,1,0,1\n3", "expected_output": "True"},
        {"input": "1,1,0\n3", "expected_output": "False"},
        {"input": "1,1,1,1\n4", "expected_output": "True"},
        {"input": "0,0,0,0\n1", "expected_output": "False"},
        {"input": "1,1,1,0,1,1,1\n3", "expected_output": "True"}
    ]
})

questions.append({
    "title": "LRU In-Memory Cache Key Finder",
    "description": "Imagine a system that keeps K most recently used cache keys. Given a sequence of N requested keys, what is the sequence of keys inside the cache from most recent to least recent after all N requests?",
    "difficulty": "medium",
    "input_format": "Line 1: Capacity K\\nLine 2: N requests\\nLine 3: space separated integer keys.",
    "output_format": "Space separated keys in cache, most recent first.",
    "constraints": "1 <= K <= 10^4, N <= 10^5",
    "sample_input": "3\n5\n1 2 3 4 1",
    "sample_output": "1 4 3",
    "hidden_test_cases": [
        {"input": "3\n5\n1 2 3 4 1", "expected_output": "1 4 3"},
        {"input": "1\n3\n5 5 5", "expected_output": "5"},
        {"input": "2\n4\n1 2 1 2", "expected_output": "2 1"},
        {"input": "10\n3\n1 2 3", "expected_output": "3 2 1"},
        {"input": "4\n6\n1 2 3 4 5 1", "expected_output": "1 5 4 3"}
    ]
})

questions.append({
    "title": "Rate Limit Buckets (Prefix Sum Array)",
    "description": "Given an array representation `nums` of your API's load, return an array `output` such that `output[i]` is equal to the product of all elements of `nums` except `nums[i]`. Must run in O(n) without using division.",
    "difficulty": "medium",
    "input_format": "Comma separated string of API load ints.",
    "output_format": "Comma separated string of calculated outputs.",
    "constraints": "2 <= length <= 10^5. Elements are [-30, 30].",
    "sample_input": "1,2,3,4",
    "sample_output": "24,12,8,6",
    "hidden_test_cases": [
        {"input": "1,2,3,4", "expected_output": "24,12,8,6"},
        {"input": "-1,1,0,-3,3", "expected_output": "0,0,9,0,0"},
        {"input": "2,2", "expected_output": "2,2"},
        {"input": "1,0,0", "expected_output": "0,0,0"},
        {"input": "9,0", "expected_output": "0,9"}
    ]
})

questions.append({
    "title": "Top K Fraud Bots",
    "description": "Given an array of IP addresses represented as strings, return the K most frequent IPs. You may return the answer in any order but they must be accurate.",
    "difficulty": "medium",
    "input_format": "Line 1: Commma separated strings.\\nLine 2: K",
    "output_format": "Comma separated IP addresses SORTED alphabetically to standardize response.",
    "constraints": "1 <= K <= Total unique IPs.",
    "sample_input": "192,192,192,1.1,1.1,5.5\n2",
    "sample_output": "1.1,192",
    "hidden_test_cases": [
        {"input": "192,192,192,1.1,1.1,5.5\n2", "expected_output": "1.1,192"},
        {"input": "botA\n1", "expected_output": "botA"},
        {"input": "botA,botA,botB,botB,botB,botC\n2", "expected_output": "botA,botB"},
        {"input": "a,b,c,a,b,c,a\n1", "expected_output": "a"},
        {"input": "x,y,z,z,y,x,z\n2", "expected_output": "x,z"}
    ]
})

questions.append({
    "title": "System Uptime Validation",
    "description": "Given a grid matrix map of your server floor representing 1 (uptime) and 0 (downtime). Discover the number of clustered uptimes (islands). A cluster is formed by adjacent 1s horizontally or vertically.",
    "difficulty": "medium",
    "input_format": "Line 1: N rows, M cols.\\nLine 2..N+1: string of 0s and 1s",
    "output_format": "Integer number of islands",
    "constraints": "1 <= N, M <= 300.",
    "sample_input": "4 5\n11110\n11010\n11000\n00000",
    "sample_output": "1",
    "hidden_test_cases": [
        {"input": "4 5\n11110\n11010\n11000\n00000", "expected_output": "1"},
        {"input": "4 5\n11000\n11000\n00100\n00011", "expected_output": "3"},
        {"input": "1 1\n1", "expected_output": "1"},
        {"input": "1 1\n0", "expected_output": "0"},
        {"input": "3 3\n101\n010\n101", "expected_output": "5"}
    ]
})

questions.append({
    "title": "Longest User ID Without Repeating",
    "description": "Given a generated UID string, find the length of the longest substring within it without repeating characters.",
    "difficulty": "medium",
    "input_format": "Any string",
    "output_format": "Integer length",
    "constraints": "0 <= s.length <= 5 * 10^4",
    "sample_input": "abcabcbb",
    "sample_output": "3",
    "hidden_test_cases": [
        {"input": "abcabcbb", "expected_output": "3"},
        {"input": "bbbbb", "expected_output": "1"},
        {"input": "pwwkew", "expected_output": "3"},
        {"input": "", "expected_output": "0"},
        {"input": "abcdefg", "expected_output": "7"}
    ]
})


questions.append({
    "title": "Coin Change Logistics",
    "description": "Given an integer array denoting server payment coin denominations, and an integer amount representing target payments, return the fewest number of coins to make up that amount. Return -1 if impossible.",
    "difficulty": "medium",
    "input_format": "Line 1: Comma separated valid coins\\nLine 2: Target integer",
    "output_format": "Integer response",
    "constraints": "Coins max length 12, Amount <= 10^4.",
    "sample_input": "1,2,5\n11",
    "sample_output": "3",
    "hidden_test_cases": [
        {"input": "1,2,5\n11", "expected_output": "3"},
        {"input": "2\n3", "expected_output": "-1"},
        {"input": "1\n0", "expected_output": "0"},
        {"input": "1\n1", "expected_output": "1"},
        {"input": "1,2\n2", "expected_output": "1"}
    ]
})


questions.append({
    "title": "Task Scheduling Array",
    "description": "Given a character array representing server tasks 'A'-'Z' and an integer n cooling interval. You must wait n units between exactly the same tasks. Find minimum total intervals required.",
    "difficulty": "medium",
    "input_format": "Line 1: Comma separated task chars\\nLine 2: n",
    "output_format": "Integer output",
    "constraints": "Tasks length 10^4, 0<=n<=100.",
    "sample_input": "A,A,A,B,B,B\n2",
    "sample_output": "8",
    "hidden_test_cases": [
        {"input": "A,A,A,B,B,B\n2", "expected_output": "8"},
        {"input": "A,A,A,B,B,B\n0", "expected_output": "6"},
        {"input": "A,A,A,A,A,A,B,C,D,E,F,G\n2", "expected_output": "16"},
        {"input": "A\n1", "expected_output": "1"},
        {"input": "A,B,C\n0", "expected_output": "3"}
    ]
})


questions.append({
    "title": "Decode Encrypted File",
    "description": "A message containing digits from 1-26 is mapped to A-Z. Determine the total number of ways to decode it.",
    "difficulty": "medium",
    "input_format": "String digits.",
    "output_format": "Integer output.",
    "constraints": "String length up to 100. May contain leading zeros.",
    "sample_input": "226",
    "sample_output": "3",
    "hidden_test_cases": [
        {"input": "226", "expected_output": "3"},
        {"input": "12", "expected_output": "2"},
        {"input": "06", "expected_output": "0"},
        {"input": "11106", "expected_output": "2"},
        {"input": "10", "expected_output": "1"}
    ]
})

questions.append({
    "title": "Subsets of Data Architecture",
    "description": "Given a list of available database types mapping to unique integers, return all possible architecture sub-groupings. (Power set). Print them as a sorted JSON string array of arrays to enforce output constraints. e.g. [[], [1], [1,2], [2]]",
    "difficulty": "medium",
    "input_format": "Comma separated string.",
    "output_format": "Compact JSON string (no spaces array)",
    "constraints": "1 <= nums length <= 10. All distinct.",
    "sample_input": "1,2",
    "sample_output": "[[],[1],[1,2],[2]]",
    "hidden_test_cases": [
        {"input": "1,2", "expected_output": "[[],[1],[1,2],[2]]"},
        {"input": "0", "expected_output": "[[],[0]]"},
        {"input": "1,2,3", "expected_output": "[[],[1],[1,2],[1,2,3],[1,3],[2],[2,3],[3]]"},
        {"input": "", "expected_output": "[[]]"},
        {"input": "7", "expected_output": "[[],[7]]"}
    ]
})

questions.append({
    "title": "Rotate Matrix Logs",
    "description": "Rotate an N x N 2D array matrix of log codes by 90 degrees clockwise in place. Output by space-separated rows separated by newlines.",
    "difficulty": "medium",
    "input_format": "Line 1: N\\nLine 2..N+1: Space separated matrix array of rows.",
    "output_format": "Matrix output.",
    "constraints": "n == matrix.length == matrix[i].length up to 20.",
    "sample_input": "3\n1 2 3\n4 5 6\n7 8 9",
    "sample_output": "7 4 1\n8 5 2\n9 6 3",
    "hidden_test_cases": [
        {"input": "3\n1 2 3\n4 5 6\n7 8 9", "expected_output": "7 4 1\n8 5 2\n9 6 3"},
        {"input": "2\n1 2\n3 4", "expected_output": "3 1\n4 2"},
        {"input": "1\n5", "expected_output": "5"},
        {"input": "4\n5 1 9 11\n2 4 8 10\n13 3 6 7\n15 14 12 16", "expected_output": "15 13 2 5\n14 3 4 1\n12 6 8 9\n16 7 10 11"},
        {"input": "3\n1 1 1\n2 2 2\n3 3 3", "expected_output": "3 2 1\n3 2 1\n3 2 1"}
    ]
})

questions.append({
    "title": "Merge File Intervals",
    "description": "Given a collection of system downtime intervals `[start, end]`, merge all overlapping downtimes and return the merged array.",
    "difficulty": "medium",
    "input_format": "Line 1: N count\\nNext N lines: start and end separated by space.",
    "output_format": "Output intervals sorted, separated by newline.",
    "constraints": "Up to 10^4 intervals.",
    "sample_input": "4\n1 3\n2 6\n8 10\n15 18",
    "sample_output": "1 6\n8 10\n15 18",
    "hidden_test_cases": [
        {"input": "4\n1 3\n2 6\n8 10\n15 18", "expected_output": "1 6\n8 10\n15 18"},
        {"input": "2\n1 4\n4 5", "expected_output": "1 5"},
        {"input": "1\n1 2", "expected_output": "1 2"},
        {"input": "3\n1 10\n2 3\n4 8", "expected_output": "1 10"},
        {"input": "3\n1 2\n2 3\n3 4", "expected_output": "1 4"}
    ]
})

questions.append({
    "title": "Validate Binary Search Tree",
    "description": "Given tree node inputs organized in level-order JSON formatting `[val, left, right... ]`, determine if it is a valid BST.",
    "difficulty": "medium",
    "input_format": "JSON array (simulate level-order traversal, null for empty nodes)",
    "output_format": "True or False",
    "constraints": "Up to 10^4 nodes.",
    "sample_input": "[2,1,3]",
    "sample_output": "True",
    "hidden_test_cases": [
        {"input": "[2,1,3]", "expected_output": "True"},
        {"input": "[5,1,4,null,null,3,6]", "expected_output": "False"},
        {"input": "[2,2,2]", "expected_output": "False"},
        {"input": "[1]", "expected_output": "True"},
        {"input": "[]", "expected_output": "True"}
    ]
})

questions.append({
    "title": "Target Cloud Traffic Depth",
    "description": "You receive traffic arrays spanning two servers, sorted locally. Find the exact median traffic amount without merging the entire arrays explicitly. Expect an O(log(m+n)) runtime scale mechanism check.",
    "difficulty": "medium",
    "input_format": "Line 1: space separated int array 1.\\nLine 2: space separated int array 2. Both are sorted.",
    "output_format": "Float string median. (e.g. 2.0 or 2.5)",
    "constraints": "Total m+n up to 2000.",
    "sample_input": "1 3\n2",
    "sample_output": "2.0",
    "hidden_test_cases": [
        {"input": "1 3\n2", "expected_output": "2.0"},
        {"input": "1 2\n3 4", "expected_output": "2.5"},
        {"input": "0 0\n0 0", "expected_output": "0.0"},
        {"input": "\n1", "expected_output": "1.0"},
        {"input": "2\n", "expected_output": "2.0"}
    ]
})

with open(os.path.join(os.path.dirname(__file__), "seed_coding_questions_2.sql"), "w") as f:
    f.write("USE examdatabase;\n\nINSERT INTO coding_questions (title, description, difficulty, input_format, output_format, constraints, sample_input, sample_output, hidden_test_cases, time_limit) VALUES\n")
    
    values = []
    for q in questions:
        values.append(create_insert(q))
        
    f.write(",\n".join(values) + ";")
