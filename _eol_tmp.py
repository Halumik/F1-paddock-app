import os
for f in ['index.html', 'css/styles.css', 'js/app.js']:
    p = os.path.join(r'C:/Users/oklli/Downloads/deepseek harness', f)
    b = open(p, 'rb').read()
    crlf = b.count(b'\r\n')
    print(f, 'CRLF:', crlf, 'LF-only:', b.count(b'\n') - crlf, 'bytes:', len(b))
print('temp file gone:', not os.path.exists(r'C:/Users/oklli/Downloads/deepseek harness/_check_tmp.py'))
