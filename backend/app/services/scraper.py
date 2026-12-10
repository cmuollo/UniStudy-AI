import httpx
from bs4 import BeautifulSoup


async def scrape_url_text(url: str) -> str:
    """Scarica una pagina web ed estrae il testo principale pulito."""
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        )
    }

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
        response = await client.get(url, headers=headers)
        response.raise_for_status()

    soup = BeautifulSoup(response.text, "html.parser")

    for element in soup(["script", "style", "nav", "header", "footer", "aside", "iframe", "noscript"]):
        element.decompose()

    lines = (line.strip() for line in soup.get_text().splitlines())
    chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
    text_content = "\n".join(chunk for chunk in chunks if chunk)

    if not text_content:
        raise ValueError("Impossibile estrarre testo leggibile dall'URL indicato.")

    return text_content
