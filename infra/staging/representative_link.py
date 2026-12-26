"""Read the synthetic representative's confirmation URL from the isolated Mailpit."""
import json
import re
from urllib.parse import parse_qs, urlsplit
from http.client import HTTPConnection

target = "original-representative@staging.invalid"
def mail_json(path):
    connection = HTTPConnection("mail", 8025, timeout=5)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError("Unexpected Mailpit response")
        return json.load(response)
    finally:
        connection.close()


messages = mail_json("/api/v1/messages")["messages"]
message_id = next(row["ID"] for row in messages if any(address["Address"] == target for address in row["To"]))
if not isinstance(message_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", message_id):
    raise ValueError("Invalid Mailpit message identifier")
body = mail_json("/api/v1/message/" + message_id)["Text"]
link = body.strip().splitlines()[-1]
url = urlsplit(link)
if (url.netloc != "localhost:18443" or url.scheme != "https"
        or url.path != "/representatives.html" or url.query):
    raise ValueError("Unexpected representative confirmation URL")
# Django deliberately keeps the verification data in the fragment, so it
# is not sent in HTTP request URLs. Allow only its two expected fields.
fields = parse_qs(url.fragment, strict_parsing=True, keep_blank_values=True, max_num_fields=2)
if (set(fields) != {"verify_account", "verify_token"}
        or len(fields["verify_account"]) != 1 or len(fields["verify_token"]) != 1
        or not re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", fields["verify_account"][0])
        or not re.fullmatch(r"[0-9a-z]{1,13}-[0-9a-f]{32}", fields["verify_token"][0])):
    raise ValueError("Invalid representative confirmation fragment")
print(link)
