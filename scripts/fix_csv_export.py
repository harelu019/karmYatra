with open('src/hooks/useFocusSessions.ts', 'r', encoding='utf-8') as f:
    code = f.read()

# Replace faulty replace(/"/g, ) with replace(/"/g, '""')
code = code.replace('(s.taskTitle || "").replace(/"/g, ),', '(s.taskTitle || "").replace(/"/g, \'""\'),')
code = code.replace('(s.segmentName || "").replace(/"/g, ),', '(s.segmentName || "").replace(/"/g, \'""\'),')
code = code.replace('(s.notes || "").replace(/"/g, ),', '(s.notes || "").replace(/"/g, \'""\'),')

# Fix split join("\n");
code = code.replace('.join("\n\n");', '.join("\\n");')
code = code.replace('.join("\n");', '.join("\\n");')

with open('src/hooks/useFocusSessions.ts', 'w', encoding='utf-8') as f:
    f.write(code)

print("useFocusSessions.ts fixed.")
