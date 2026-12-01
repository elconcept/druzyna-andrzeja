# Prawobiorca application logic

## 1. Introduction

Prawobiorca is an application for searching legal acts. Vector search lets users find relevant acts and provisions with natural language queries.
Logged-in users can also manage cases, which collect provisions from several documents and serve as the basis for generating applications in DOCX format.

## 2. User Roles

### 2.1. Guest (Unlogged User)

- Has access only to public, predefined documents.
- Can browse and search documents.
- Cannot save any data.

### 2.2. Logged User

- Has all Guest permissions.
- Can add private documents.
- Can create and manage cases.
- Can generate DOCX applications from the materials of a case.

### 2.3. Administrator

- Has all Logged User permissions.
- Can add, edit and delete public documents. When adding a public document, can assign it to an organization and optionally to one of its suborganizations. The assignment cannot be changed later. Private documents never belong to an organization.
- Can generate document descriptions with AI, when adding a document (selected by default) or after it has been prepared. Descriptions support searching for relevant legal acts on the Main Screen.
- Can generate AI summaries of the articles (or `§` units) of a public document, when adding it (selected by default) or after it has been prepared. Each unit gets a label of 2–4 words and a short description, shown in the Document Search View. Private documents do not get summaries.
- Manages application templates. A template can be assigned to an organization and optionally to one of its suborganizations.
- Manages organizations and their suborganizations.
- Sets the prices of paid operations and the budgets.
- Can search legal acts from an AI assistant (e.g. Claude) through the MCP server, after connecting it in the MCP Clients View.

### 2.4. Usage Limits

Operations that use AI services are paid from budgets expressed in conventional złoty; the prices do not reflect real costs. Daily budgets are renewed at midnight, Polish time. The Administrator sets the prices and budgets in the Usage Tariff View; the values below are the initial ones.

| Operation | Price |
| --- | --- |
| Semantic search (regulations, sections of a regulation, AI-assisted application template search) | 0.03 zł |
| Application generation | 0.50 zł |
| Preparation of a private document (also when retried) | 1.00 zł |

| Payer | Budget |
| --- | --- |
| Guest | 2 zł per IP address, and 50 zł shared by all guests |
| Logged User | 5 zł per account |
| Administrator | unlimited – never charged |
| Administrator through MCP | 30 zł per month, shared by all MCP clients |

- A guest who shares an IP address with many people (e.g. a university network) should create an account to get an individual budget.
- A failed application generation or document preparation is refunded; a failed search is not.
- When the budget is used up, the operation is rejected and the user is told to log in (guest) or to come back the next day (logged user). The MCP budget is renewed on the first day of the month.
- Regardless of the budgets, the real LLM cost of the whole system is capped monthly (`LLM_SERVICE_MONTHLY_COST_LIMIT_PLN`).
- A fixed 15-minute window allows 5 failed or pending login attempts for the same username from the same IP address. A successful login releases its reserved attempt; an interrupted request keeps it until the window ends. Once the limit is reached, further attempts are blocked until an attempt is released or the window ends.
- One IP address can make 20 registration attempts a day.

---

## 3. Views and Functionalities

### 3.1. Main Screen

The starting point of the application.

**Public documents (all users):**

- **Publiczne regulacje** lists predefined legal acts. Guests can only read them.
- **Search by description**: the user describes an issue in natural language to find relevant acts. The query is compared with document descriptions; documents without a description vector do not appear in the results. Clearing the query restores the full list for the current filters.
- **Search controls**: a minimum similarity threshold, sorting by name or relevance and a document type filter. Each result shows its similarity score. The query, threshold and sort order are stored in the page URL.
- Clicking a document opens the [Document Search View](#32-document-search-view).

**Organization filter:** the organization and suborganization are selected in the sidebar or above the public document list. The filter is only a convenience; all public documents stay accessible.

| Selection | Public documents shown |
| --- | --- |
| No organization | All public documents |
| Organization | Documents of the organization and all its suborganizations |
| Suborganization | Documents of the suborganization and documents assigned to the whole organization (e.g. the university statute) |

General documents, not assigned to any organization (e.g. the Civil Code), are shown with every selection.

**User documents (Logged User):**

- **Regulacje użytkownika** lists the user's private documents. The user can upload files (legal acts, regulations), edit their name and description, and delete them.
- Saving a description makes a private document searchable by description. The Main Screen search covers both lists; the organization filter applies only to public documents.
- **Automatic indexing**: once an upload is confirmed, indexing (creating embeddings) is queued automatically.
- **Preparation status**: each file shows its state (`NOT_STARTED`, `IN_PROGRESS`, `PREPARED`, `FAILED`). Only `PREPARED` files can be searched in the Document Search View.
- **Retry**: a file that ends up `FAILED` after the automatic attempts can be retried by the user.

**Sidebar (Logged User):**

- **Moje sprawy** lists the user's cases. The user can create a case, open it in the [Case View](#33-case-view) and delete it (with confirmation). Deleting the currently opened case redirects to the Main Screen.
- The pin icon sets the active case, to which provisions are added in the Document Search View.
- **Administracja**, visible only to the Administrator, expands in place and links to [Szablony wniosków](#34-application-templates-view), [Organizacje](#35-organizations-view), [Limity i cennik](#36-usage-tariff-view) and [Klienci MCP](#37-mcp-clients-view).

---

### 3.2. Document Search View

Opens after selecting a public or private document. Only the open document is searched.

- **Whole document**: without a query, the view shows all editorial units in document order, without similarity scores (`GET /api/regulations/{regulationId}/sections`). Clearing the query returns to this view.
- **Semantic search**: a natural language query, e.g. *"Regulations regarding student rights"*. A result is always a whole editorial unit (an article, or a `§` in university regulations) with its breadcrumb, e.g. *"Rozdział 4 Samorząd studencki i organizacje studenckie > Art. 110"*. Long units are chunked for retrieval only: chunks are never shown, and the unit's score combines its two best-matching chunks.
- **Order and limit**:

    | Order | Results |
    | --- | --- |
    | Relevance (default) | The 10 best units |
    | Document order | All units above the threshold; a limit set by the user keeps the first units in document order |

- **Table of contents**: when units are shown in document order, a table of contents built from their breadcrumbs is shown on the right (behind a button on mobile). Clicking an entry scrolls to the unit, a chapter scrolls to its first unit, and the entry of the visible unit is highlighted.
- **Unit summaries**: if the document has AI summaries, the table of contents shows the label next to each unit (e.g. *"Art. 110 · Samorząd studencki"*) and its description on hover. A note at the bottom of the table of contents says that the descriptions were generated by AI. Repealed units are labelled "Uchylony". Result cards show only the text of the document.
- **Pinning (Logged User)**: **Dodaj do sprawy** next to each result adds the unit to the active case. Without an active case, the user is asked to select one in the sidebar. A case can hold units from different documents.

---

### 3.3. Case View

Available only to Logged Users; used to finalize work on a legal issue.

1. **Pinned articles**: each item shows the text of the unit and its source (e.g. *"Art. 5, Civil Code"*), built from the structural metadata stored with the section. An article can be removed from the case.
2. **Application form**:
    - The template selector lists templates published by the Administrator, filtered by the sidebar selection with the [same rules as public documents](#31-main-screen). General templates are always shown.
    - Typing searches template names with approximate matching. The **Wyszukiwanie AI** switch also uses the meaning of template descriptions once the query contains a space after a word. Results are ordered by relevance, and a template's description is shown in a tooltip. An empty query shows all published templates for the current organization context. If search fails, an error is shown and the selector falls back to that full list.
    - The fields defined by the selected template (text, number, select list or date), prefilled with their default values. Required fields must be filled.
    - A description of the situation or the purpose of the letter, e.g. *"I request financial aid due to the difficult situation I found myself in after the death of a parent..."*.
3. **Generation**: **Generuj Wniosek (DOCX)** starts generation in the background. The LLM receives the template's AI instructions, the field values marked to be passed to AI, the description and all pinned articles. The generated content is inserted into the template's DOCX file.
4. **Generated applications**: the list shows each application with its name, creation date and status (**Generowanie**, **Błąd generowania**). The LLM names the application after generation; until then, the template name is shown. The list refreshes automatically while any application is being generated. A generated application can be downloaded, and any application can be deleted. Deleting the case deletes its applications.

---

### 3.4. Application Templates View

Available only to the Administrator; used to manage the templates of applications generated in the Case View.

1. **Template list**: shows each template with its status (**Niewczytany**, **Szkic**, **Opublikowany**). A template can be deleted (with confirmation); applications already generated from it are kept. Clicking a template opens the Template Editor.
2. **Adding a template**: the Administrator uploads a DOCX file and names the template (by default the file name). The DOCX file is a Jinja2 template that must contain the `paragraphs` variable, where the generated content is inserted. `current_date` is filled automatically with the current date in Polish time (`Europe/Warsaw`). Every other variable becomes a template field. The new template gets the **Szkic** status and default AI instructions.
3. **Template Editor**:
    - The template name and a short description of when to use it. The description is shown during template selection and supports AI-assisted template search.
    - Generating the description with AI from the name, instructions, fields and DOCX content. The draft is saved first. While generation runs, editing is disabled and the page refreshes the status automatically. A failed generation is shown and can be retried.
    - An organization and optionally a suborganization; a template without an organization is general.
    - The AI instructions, edited in Markdown.
    - For each field: label, type (text, number, select list, date), optional validation regex (text only), options (select list only, required), optional default value, and the **Wymagane** and **Przekaż do AI** flags.
    - Downloading and previewing the DOCX file.
    - Only a draft can be edited; a published template must be unpublished first.
4. **Publishing**: a draft with non-empty AI instructions can be published. Only published templates are available in the Case View. Unpublishing returns the template to **Szkic**.

---

### 3.5. Organizations View

Available only to the Administrator; used to manage organizations (e.g. Politechnika Wrocławska) and their suborganizations (e.g. faculties).

- The list shows each organization's name and short name; an organization expands to show its suborganizations.
- Organizations and suborganizations can be added, edited and deleted (with confirmation):

| Deleted | Public documents and suborganizations | Application templates |
| --- | --- | --- |
| Organization | Deleted together with it | Kept and become general |
| Suborganization | Its public documents are deleted | Kept and stay assigned to the whole organization |

### 3.6. Usage Tariff View

Available only to the Administrator; used to set the prices and budgets described in [Usage Limits](#24-usage-limits).

- A form with the prices of semantic search, application generation and document preparation, the daily budgets of an account, of a guest IP address and of all guests together, and the monthly budget of all MCP clients. All values are in złoty and cannot be negative.
- Saving changes the values immediately for all users. A new budget applies to the amounts already spent in the current period; a refund uses the current price.

### 3.7. MCP Clients View

Available only to the Administrator; used to connect AI assistants (e.g. Claude) to the search of legal acts through the MCP server at `/api/mcp`.

- The list shows MCP clients with their name and creation date.
- Adding a client by name shows, once, the MCP server address, the Client ID and the Client Secret, to be entered in the assistant (in Claude: a custom connector with the Client ID and Client Secret in the advanced settings). Only a hash of the secret is stored, so it cannot be shown again.
- Deleting a client (with confirmation) disconnects all assistants connected with it.

**Connecting an assistant:**

- The assistant opens the consent page in the browser. After logging in, the Administrator sees the client name and allows or denies access. Only an Administrator can allow it.
- The assistant can then search public documents and the Administrator's private documents, search inside a document and read its details. It can also browse a paginated table of contents with available article summaries and read the full text of a provision by its citation or section ID. Only semantic searches draw on the monthly MCP budget.
