"""Read the synthetic representative's confirmation URL from the isolated Mailpit."""
import json
import re
from urllib.parse import urlsplit
from urllib.request import urlopen

target = "original-representative@staging.invalid"
with urlopen("http://mail:8025/api/v1/messages", timeout=5) as response:
    messages = json.load(response)["messages"]
message_id = next(row["ID"] for row in messages if any(address["Address"] == target for address in row["To"]))
if not isinstance(message_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", message_id):
    raise ValueError("Invalid Mailpit message identifier")
with urlopen("http://mail:8025/api/v1/message/" + message_id, timeout=5) as response:
    body = json.load(response)["Text"]
link = body.strip().splitlines()[-1]
url = urlsplit(link)
if (url.netloc != "localhost:18443" or url.scheme != "https"
        or url.path != "/representatives.html" or url.fragment):
    raise ValueError("Unexpected representative confirmation URL")
print(link)
