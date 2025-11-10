# Notebook Management

The Copilot Library extension now includes a dedicated **Notebooks** tree view to help you organize and manage your Jupyter notebooks and other notebook files.

## Features

### Supported Notebook Types

- Jupyter Notebooks (`.ipynb`)
- Julia scripts (`.jl`)
- R scripts (`.r`)
- R Markdown (`.rmd`)
- Quarto documents (`.qmd`)

### Adding Notebooks to the Library

1. **From Explorer Context Menu:**

   - Right-click any supported notebook file in the Explorer
   - Select **Copilot Library** → **Add Notebook to Library**
   - Choose a folder (or select "Uncategorized")
   - Optionally add tags and description

2. **From Command Palette:**
   - Open Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
   - Run `Copilot Library: Add Notebook to Library`

### Organizing Notebooks

#### Folder Management

- **Create Folder:** Click the `+` icon in the Notebooks view toolbar
- **Create Subfolder:** Right-click a folder → **Create Subfolder**
- **Delete Folder:** Right-click a folder → **Delete Notebook Folder**
  - Choose to delete notebooks or move them to "Uncategorized"

#### Drag and Drop

- Drag notebooks between folders to organize them
- Supports multi-select for moving multiple notebooks at once

### View Modes

The Notebooks tree supports multiple view modes:

1. **Folders View** (Default)

   - Organizes notebooks in a hierarchical folder structure
   - Supports nested folders
   - Click folder icon in toolbar or run `View by Folders`

2. **Languages View**

   - Groups notebooks by language (Jupyter, R, Julia, etc.)
   - Click language icon in toolbar or run `View by Languages`

3. **Recently Opened**

   - Shows notebooks sorted by last opened time
   - Limited to 20 most recent notebooks
   - Run `View Recently Opened`

4. **Search Mode**
   - Search notebooks by name, tags, description, folder, or language
   - Click search icon in toolbar or run `Search Notebooks`
   - Clear search to return to previous view

### Managing Notebook Metadata

Right-click a notebook and select **Edit Notebook Metadata** to update:

- Description
- Tags

The file path and language are detected automatically.

### Opening Notebooks

- **Single click:** Preview notebook
- **Double click:** Open notebook in editor
- **Context menu:** Right-click → **Open Notebook**

The extension tracks when you open notebooks and updates the "Recently Opened" view.

### Notebook Statistics

Click the statistics icon in the toolbar or run `Show Notebook Statistics` to view:

- Total number of notebooks
- Distribution by language
- Recently opened count
- Total folders

### Removing Notebooks

Right-click a notebook → **Delete Notebook from Library**

**Note:** This removes the notebook from the library but does NOT delete the actual file.

## Storage

Notebooks metadata is stored in:

- Default: Extension's global storage
- Custom: Configure `copilotLibrary.storagePath` setting

Files stored:

- `notebooks.json` - Notebook metadata
- `notebook-folders.json` - Folder structure

## Tips

- Use tags to categorize notebooks (e.g., "tutorial", "production", "experiment")
- Organize related notebooks into folders by project or topic
- Use the search feature to quickly find notebooks across your library
- The Recently Opened view helps you resume work on active notebooks
- Drag and drop makes it easy to reorganize your notebook library

## Real-time Synchronization

When using a cloud-synced storage path (OneDrive, Dropbox, etc.), changes made in other VS Code instances will automatically sync across machines:

- New notebooks added elsewhere appear automatically
- Folder structure updates in real-time
- Metadata changes sync instantly

A status bar notification appears when external changes are detected.
