"""Read the synthetic representative's confirmation URL from the isolated Mailpit."""
import json
from urllib.parse import urlsplit
from urllib.request import urlopen

target = "original-representative@staging.invalid"
with urlopen("http://mail:8025/api/v1/messages", timeout=5) as response:
    messages = json.load(response)["messages"]
message_id = next(row["ID"] for row in messages if any(address["Address"] == target for address in row["To"]))
with urlopen("http://mail:8025/api/v1/message/" + message_id, timeout=5) as response:
    body = json.load(response)["Text"]
link = body.strip().splitlines()[-1]
url = urlsplit(link)
assert url.hostname == "localhost" and url.scheme == "https" and url.path == "/representatives.html"
print(link)
