# Manual E2E Test (Frontend + Backend)

Run this scenario locally with the API, worker, object storage, extraction, embedding and LLM services running. From the repository root, initialize the database with `just init-db`. The steps use the Polish labels shown in the app.

## 1. Log In

Sign in as `PrawobiorcaTester` with password `PrawobiorcaPassword1;`. Click “Zaloguj”.

## 2. Application Template

If a published template exists, continue to step 3. The seeded `PrawobiorcaTester` account has administrator rights.

1. Open “Szablony wniosków” in the sidebar.
2. Add a template using a DOCX file that contains the `paragraphs` variable. Click “Dodaj”.
3. Open the template, configure its fields and click “Zapisz i opublikuj”.
4. Check that the status is “Opublikowany”.

## 3. Create a Case

In “Moje sprawy”, create a case named “Odwołanie od skreślenia”, or choose your own name.

## 4. Open a Legal Document

In “Publiczne regulacje”, open the search view for a prepared regulation, such as the seeded `PWr - regulamin studiow.pdf`.

## 5. Select the Active Case

In the sidebar under “Moje sprawy”, check that the case from step 3 has a filled pin icon. To activate another case, click its pin.

## 6. Search

1. In “Twoje zapytanie”, enter a question such as “Ile mam dni na odwołanie się od decyzji o skreśleniu z listy studentów?”.
2. Click “Przeszukaj”.
3. Find the result with the highest “Podobieństwo” value and click “Dodaj do sprawy”.

## 7. Generate an Application

1. Open the application form in the case details. Choose a published template and fill in its fields.
2. Describe the situation. For example, “Wnoszę o uchylenie decyzji o skreśleniu z listy studentów z powodu długotrwałej hospitalizacji w trakcie sesji.”
3. Click “Generuj Wniosek (DOCX)”. Check for the confirmation message and a new application with generation in progress.
4. When the status disappears, click “Pobierz”. Verify that the browser downloads the generated DOCX file.
