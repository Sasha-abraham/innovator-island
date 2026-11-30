
(() => {
  const ISSUE_REPORTS_API =
    "https://e2y6imk9j5.execute-api.us-east-1.amazonaws.com/Prod/IssueReports";

  const form = document.getElementById("issue-report-form");
  const anonymousCheckbox = document.getElementById("issue-anonymous");
  const contactWrap = document.getElementById("issue-contact-wrap");
  const submitButton = document.getElementById("issue-submit-btn");
  const statusElement = document.getElementById("issue-report-status");

  const lookupForm = document.getElementById("issue-lookup-form");
  const lookupTicket = document.getElementById("issue-lookup-ticket");
  const lookupButton = document.getElementById("issue-lookup-btn");
  const lookupMessage = document.getElementById("issue-lookup-message");
  const lookupResult = document.getElementById("issue-lookup-result");

  if (!form || !anonymousCheckbox || !contactWrap ||
      !submitButton || !statusElement ||
      !lookupForm || !lookupTicket ||
      !lookupButton || !lookupMessage || !lookupResult) {
    console.error("Issue Reports form elements could not be found.");
    return;
  }

  function updateContactVisibility() {
    contactWrap.hidden = anonymousCheckbox.checked;
  }

  function parseApiResponse(envelope) {
    if (envelope && envelope.body) {
      return typeof envelope.body === "string"
        ? JSON.parse(envelope.body)
        : envelope.body;
    }
    return envelope;
  }

  function formatDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Unavailable";
    }

    return date.toLocaleString();
  }

  function displayLookupResult(result) {
    const fields = [
      ["Ticket ID", result.ticketId],
      ["Category", result.category],
      ["Status", result.status],
      ["Submitted", formatDate(result.submitted)],
      ["Last updated", formatDate(result.lastUpdated)]
    ];

    lookupResult.replaceChildren();

    const list = document.createElement("dl");

    fields.forEach(([label, value]) => {
      const term = document.createElement("dt");
      term.textContent = label;

      const description = document.createElement("dd");
      description.textContent = String(value ?? "Unavailable");

      list.append(term, description);
    });

    lookupResult.appendChild(list);
    lookupResult.hidden = false;
  }

  anonymousCheckbox.addEventListener("change", updateContactVisibility);
  updateContactVisibility();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!form.reportValidity()) return;

    const isAnonymous = anonymousCheckbox.checked;

    const payload = {
      category: document.getElementById("issue-category").value,
      location: document.getElementById("issue-location").value.trim(),
      description: document.getElementById("issue-description").value.trim(),
      isAnonymous
    };

    if (!isAnonymous) {
      payload.contact =
        document.getElementById("issue-contact").value.trim();
    }

    submitButton.disabled = true;
    submitButton.textContent = "SUBMITTING...";
    statusElement.dataset.state = "";
    statusElement.textContent = "Submitting your report securely...";

    try {
      const response = await fetch(ISSUE_REPORTS_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      const result = parseApiResponse(await response.json());

      if (!response.ok || result.success === false ||
          !result.ticketId) {
        throw new Error(
          result.message || `API request failed (${response.status})`
        );
      }

      statusElement.dataset.state = "success";
      statusElement.textContent =
        `${result.message || "Your issue has been submitted successfully."} ` +
        `Ticket ID: ${result.ticketId}. ` +
        "Save your Ticket ID to check your report status later.";

      form.reset();
      anonymousCheckbox.checked = true;
      updateContactVisibility();

    } catch (error) {
      console.error("Issue Report submission failed:", error);
      statusElement.dataset.state = "error";
      statusElement.textContent =
        `Your report could not be submitted: ${error.message}. Please try again.`;

    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "SUBMIT ISSUE REPORT ↗";
    }
  });

  lookupForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!lookupForm.reportValidity()) return;

    const ticketId = lookupTicket.value.trim().toUpperCase();

    if (!/^ISS-\d{8}-(?:[A-F0-9]{8}|[A-F0-9]{16})$/.test(ticketId)) {
      lookupMessage.dataset.state = "error";
      lookupMessage.textContent = "Enter a valid Ticket ID.";
      lookupResult.hidden = true;
      return;
    }

    lookupButton.disabled = true;
    lookupButton.textContent = "CHECKING...";
    lookupMessage.dataset.state = "";
    lookupMessage.textContent = "Checking your report...";
    lookupResult.hidden = true;

    try {
      const response = await fetch(`${ISSUE_REPORTS_API}/status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ ticketId })
      });

      const result = parseApiResponse(await response.json());

      if (!response.ok || !result.ticketId) {
        throw new Error(
          result.message || "Report not found. Check your Ticket ID."
        );
      }

      displayLookupResult(result);
      lookupMessage.dataset.state = "success";
      lookupMessage.textContent = "Your report status was retrieved successfully.";

    } catch (error) {
      console.error("Issue Report status lookup failed:", error);
      lookupMessage.dataset.state = "error";
      lookupMessage.textContent =
        error.message || "Unable to retrieve your report status. Please try again.";
      lookupResult.hidden = true;

    } finally {
      lookupButton.disabled = false;
      lookupButton.textContent = "CHECK STATUS ↗";
    }
  });
})();
