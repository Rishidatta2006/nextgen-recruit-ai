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

# --- 10 HARD QUESTIONS ---
questions.append({
    "title": "Data Center Flood Defense (Trapping Rain Water)",
    "description": "Given n non-negative integers representing an elevation map where the width of each bar is 1, compute how much water it can trap after a server cooler pipe bursts. O(N) constraint.",
    "difficulty": "hard",
    "input_format": "Space separated elevation metrics.",
    "output_format": "Integer output volume.",
    "constraints": "n == height.length, 1 <= n <= 2 * 10^4",
    "sample_input": "0 1 0 2 1 0 1 3 2 1 2 1",
    "sample_output": "6",
    "hidden_test_cases": [
        {"input": "0 1 0 2 1 0 1 3 2 1 2 1", "expected_output": "6"},
        {"input": "4 2 0 3 2 5", "expected_output": "9"},
        {"input": "1 1 1", "expected_output": "0"},
        {"input": "5 4 3 2 1", "expected_output": "0"},
        {"input": "100 0 100", "expected_output": "100"}
    ]
})

questions.append({
    "title": "Merge Network Feeds (K Sorted Arrays)",
    "description": "You are given an array of k networks, each linked list is sorted in ascending order. Merge all the networks into one sorted feed (array) and return it. O(N log k) required.",
    "difficulty": "hard",
    "input_format": "Line 1: K (networks)\\nNext K lines: space separated integer payloads.",
    "output_format": "Space separated merged feed.",
    "constraints": "k == lists.length <= 10^4. Node sums <= 10^4",
    "sample_input": "3\n1 4 5\n1 3 4\n2 6",
    "sample_output": "1 1 2 3 4 4 5 6",
    "hidden_test_cases": [
        {"input": "3\n1 4 5\n1 3 4\n2 6", "expected_output": "1 1 2 3 4 4 5 6"},
        {"input": "1\n", "expected_output": ""},
        {"input": "2\n1\n2", "expected_output": "1 2"},
        {"input": "2\n0\n0", "expected_output": "0 0"},
        {"input": "3\n-1\n-2\n-3", "expected_output": "-3 -2 -1"}
    ]
})

questions.append({
    "title": "Minimum Dependency Sliding Window",
    "description": "Given two package trees string `s` and a string `t` of lengths m and n. Return the minimum window substring of `s` such that every character in `t` (including duplicates) is included in the window. If there is no such substring, return empty.",
    "difficulty": "hard",
    "input_format": "Line 1: string s\\nLine 2: string t",
    "output_format": "String substring",
    "constraints": "Lengths up to 10^5.",
    "sample_input": "ADOBECODEBANC\nABC",
    "sample_output": "BANC",
    "hidden_test_cases": [
        {"input": "ADOBECODEBANC\nABC", "expected_output": "BANC"},
        {"input": "a\na", "expected_output": "a"},
        {"input": "a\naa", "expected_output": ""},
        {"input": "cabwefgewcwaefgcf\ncae", "expected_output": "cwae"},
        {"input": "bba\nab", "expected_output": "ba"}
    ]
})

questions.append({
    "title": "Alien Dictionary API Parsing",
    "description": "There is a new alien language that uses the English alphabet. However, the order among letters is unknown. You are given a list of strings words from the dictionary, sorted lexicographically by the rules of this new language. Return a string of unique chars in sorted order, or empty if invalid.",
    "difficulty": "hard",
    "input_format": "Comma separated strings.",
    "output_format": "String output.",
    "constraints": "Words length up to 100. Characters are lowercase.",
    "sample_input": "wrt,wrf,er,ett,rftt",
    "sample_output": "wertf",
    "hidden_test_cases": [
        {"input": "wrt,wrf,er,ett,rftt", "expected_output": "wertf"},
        {"input": "z,x\n", "expected_output": "zx"},
        {"input": "z,x,z\n", "expected_output": ""},
        {"input": "ab,a", "expected_output": ""},
        {"input": "zy,zx", "expected_output": "yx"}
    ]
})

questions.append({
    "title": "Maximum Profit Distributed Server Buying (K Transactions)",
    "description": "You are given an integer array prices where prices[i] is the price of a server on the ith day. You want to maximize your profit. Find the maximum profit you can achieve using AT MOST k transactions.",
    "difficulty": "hard",
    "input_format": "Line 1: k\\nLine 2: space separated integer prices",
    "output_format": "Integer max profit",
    "constraints": "k up to 100, length up to 10^4",
    "sample_input": "2\n2 4 1 2 1 5",
    "sample_output": "6",
    "hidden_test_cases": [
        {"input": "2\n2 4 1 2 1 5", "expected_output": "6"},
        {"input": "2\n3 2 6 5 0 3", "expected_output": "7"},
        {"input": "1\n5 1 2 5", "expected_output": "4"},
        {"input": "0\n1 2 3", "expected_output": "0"},
        {"input": "100\n1 2\n", "expected_output": "1"}
    ]
})

questions.append({
    "title": "Word Ladder Scaling Paths",
    "description": "A transformation sequence from word `beginWord` to word `endWord` using a dictionary `wordList` is a sequence of words where each next word differs by exactly one char. Return the number of words in the shortest transformation sequence, 0 if no sequence exists.",
    "difficulty": "hard",
    "input_format": "Line 1: beginWord\\nLine 2: endWord\\nLine 3: Comma separated dictionary",
    "output_format": "Integer output",
    "constraints": "Words length up to 10. Dictionary up to 5000.",
    "sample_input": "hit\ncog\nhot,dot,dog,lot,log,cog",
    "sample_output": "5",
    "hidden_test_cases": [
        {"input": "hit\ncog\nhot,dot,dog,lot,log,cog", "expected_output": "5"},
        {"input": "hit\ncog\nhot,dot,dog,lot,log", "expected_output": "0"},
        {"input": "a\nc\na,b,c", "expected_output": "2"},
        {"input": "cat\ndog\n", "expected_output": "0"},
        {"input": "bit\nbat\nbat", "expected_output": "2"}
    ]
})

questions.append({
    "title": "Serialize Backend Tree Graph",
    "description": "Design an algorithm to serialize and deserialize a binary tree down to an array block string. Serialization should convert the tree node layer values to a single line array `[root,l,r]`.",
    "difficulty": "hard",
    "input_format": "Valid JSON bracket array of a tree representation.",
    "output_format": "Re-serialized valid JSON representation mimicking the exact original input.",
    "constraints": "Nodes up to 10^4",
    "sample_input": "[1,2,3,null,null,4,5]",
    "sample_output": "[1,2,3,null,null,4,5]",
    "hidden_test_cases": [
        {"input": "[1,2,3,null,null,4,5]", "expected_output": "[1,2,3,null,null,4,5]"},
        {"input": "[]", "expected_output": "[]"},
        {"input": "[1]", "expected_output": "[1]"},
        {"input": "[1,2]", "expected_output": "[1,2]"},
        {"input": "[1,null,2]", "expected_output": "[1,null,2]"}
    ]
})

questions.append({
    "title": "Regex Compiler Core Engine",
    "description": "Implement regular expression matching with support for '.' and '*' without using native libraries. Returning 'True' or 'False'.",
    "difficulty": "hard",
    "input_format": "Line 1: string s\\nLine 2: string p (pattern)",
    "output_format": "True or False",
    "constraints": "s and p length <= 20",
    "sample_input": "ab\n.*",
    "sample_output": "True",
    "hidden_test_cases": [
        {"input": "ab\n.*", "expected_output": "True"},
        {"input": "aa\na", "expected_output": "False"},
        {"input": "aab\nc*a*b", "expected_output": "True"},
        {"input": "mississippi\nmis*is*p*.", "expected_output": "False"},
        {"input": "abc\nabc.*", "expected_output": "True"}
    ]
})

questions.append({
    "title": "Network Packet Max Path Sum",
    "description": "A path in a binary server data tree is a sequence of nodes where each pair is connected by an edge. Return the maximum path payload sum of any path connecting two nodes.",
    "difficulty": "hard",
    "input_format": "JSON array representing tree nodes.",
    "output_format": "Integer output max payload.",
    "constraints": "Tree values within [-1000, 1000]. Maximum 3 * 10^4 nodes.",
    "sample_input": "[-10,9,20,null,null,15,7]",
    "sample_output": "42",
    "hidden_test_cases": [
        {"input": "[-10,9,20,null,null,15,7]", "expected_output": "42"},
        {"input": "[1,2,3]", "expected_output": "6"},
        {"input": "[-3]", "expected_output": "-3"},
        {"input": "[2,-1]", "expected_output": "2"},
        {"input": "[1,-2,3]", "expected_output": "4"}
    ]
})

questions.append({
    "title": "N-Queens Server Grid Layout",
    "description": "The n-queens puzzle is the problem of placing n independent nodes on an n x n data grid such that no two attack each other. Given n, return the number of distinct solutions.",
    "difficulty": "hard",
    "input_format": "Integer n.",
    "output_format": "Integer distinct solutions.",
    "constraints": "1 <= n <= 9",
    "sample_input": "4",
    "sample_output": "2",
    "hidden_test_cases": [
        {"input": "4", "expected_output": "2"},
        {"input": "1", "expected_output": "1"},
        {"input": "2", "expected_output": "0"},
        {"input": "3", "expected_output": "0"},
        {"input": "8", "expected_output": "92"}
    ]
})

with open(os.path.join(os.path.dirname(__file__), "seed_coding_questions_3.sql"), "w") as f:
    f.write("USE examdatabase;\n\nINSERT INTO coding_questions (title, description, difficulty, input_format, output_format, constraints, sample_input, sample_output, hidden_test_cases, time_limit) VALUES\n")
    
    values = []
    for q in questions:
        values.append(create_insert(q))
        
    f.write(",\n".join(values) + ";\n")
