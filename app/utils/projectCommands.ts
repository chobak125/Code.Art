import type { UIMessage } from 'ai';
import { generateId } from './fileUtils';
import { createMessage } from '~/lib/persistence/messageMigration';

export interface ProjectCommands {
  type: string;
  language?: string;
  framework?: string;
  packageManager?: string;
  workingDirectory?: string;
  confidence?: number;
  setupCommand?: string;
  startCommand?: string;
  followupMessage: string;
}

interface FileContent {
  content: string;
  path: string;
}

type ProjectFileEntry = { type: string; content?: string } | undefined;

const commandPrefix = (directory: string) => (directory ? `cd ${JSON.stringify(directory)} && ` : '');

export function stripProjectWorkDirPrefix(filePath: string, workDir = '/home/project'): string {
  const normalizedWorkDir = workDir.replace(/\/+$/, '');
  const prefix = `${normalizedWorkDir}/`;

  if (filePath.startsWith(prefix)) {
    return filePath.slice(prefix.length);
  }

  return filePath.replace(/^\/+/, '');
}

export function collectRelativeProjectFiles(
  files: Record<string, ProjectFileEntry>,
  workDir = '/home/project',
): FileContent[] {
  return Object.entries(files).flatMap(([filePath, file]) => {
    if (file?.type !== 'file' || typeof file.content !== 'string') {
      return [];
    }

    const relativePath = stripProjectWorkDirPrefix(filePath, workDir);

    if (!relativePath || relativePath.split('/').includes('node_modules')) {
      return [];
    }

    return [{ path: relativePath, content: file.content }];
  });
}

export async function detectProjectCommands(files: FileContent[]): Promise<ProjectCommands> {
  const normalizedFiles = files
    .map((file) => ({
      ...file,
      path: stripProjectWorkDirPrefix(file.path),
    }))
    .filter((file) => file.path && !file.path.split('/').includes('node_modules'));

  const manifests = normalizedFiles.filter((file) => file.path.split('/').at(-1) === 'package.json');
  const packageFile = manifests.sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];

  if (!packageFile) {
    const htmlFile = normalizedFiles
      .filter((file) => file.path.split('/').at(-1) === 'index.html')
      .sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];

    if (htmlFile) {
      const projectDirectory = htmlFile.path.split('/').slice(0, -1).join('/');
      const prefix = commandPrefix(projectDirectory);

      return {
        type: 'Static',
        language: 'html',
        framework: 'static',
        workingDirectory: projectDirectory || '.',
        confidence: 0.99,
        startCommand: `${prefix}npx --yes serve`,
        followupMessage: '',
      };
    }

    const rootFiles = new Set(normalizedFiles.map((file) => file.path));

    if (rootFiles.has('requirements.txt') || rootFiles.has('pyproject.toml') || rootFiles.has('Pipfile')) {
      const setupCommand = rootFiles.has('Pipfile')
        ? 'pipenv install'
        : rootFiles.has('pyproject.toml')
          ? 'python -m pip install .'
          : 'python -m pip install -r requirements.txt';
      const startCommand = rootFiles.has('manage.py')
        ? 'python manage.py runserver 0.0.0.0:8000'
        : rootFiles.has('main.py')
          ? 'python main.py'
          : rootFiles.has('app.py')
            ? 'python app.py'
            : undefined;

      return {
        type: 'Python',
        language: 'python',
        framework: rootFiles.has('manage.py') ? 'django' : 'python',
        workingDirectory: '.',
        confidence: startCommand ? 0.9 : 0.7,
        setupCommand,
        startCommand,
        followupMessage: startCommand ? '' : 'Python dependencies were detected, but no safe entrypoint was found.',
      };
    }

    if (rootFiles.has('go.mod')) {
      return {
        type: 'Go',
        language: 'go',
        framework: 'go-module',
        workingDirectory: '.',
        confidence: 0.85,
        setupCommand: 'go mod download',
        startCommand: 'go run .',
        followupMessage: '',
      };
    }

    if (rootFiles.has('Cargo.toml')) {
      return {
        type: 'Rust',
        language: 'rust',
        framework: 'cargo',
        workingDirectory: '.',
        confidence: 0.85,
        setupCommand: 'cargo fetch',
        startCommand: 'cargo run',
        followupMessage: '',
      };
    }

    if (rootFiles.has('composer.json')) {
      return {
        type: 'PHP',
        language: 'php',
        framework: rootFiles.has('artisan') ? 'laravel' : 'php',
        workingDirectory: '.',
        confidence: 0.85,
        setupCommand: 'composer install --no-interaction',
        startCommand: rootFiles.has('artisan')
          ? 'php artisan serve --host=0.0.0.0 --port=8000'
          : 'php -S 0.0.0.0:8000 -t .',
        followupMessage: '',
      };
    }

    if (rootFiles.has('pom.xml') || rootFiles.has('build.gradle') || rootFiles.has('build.gradle.kts')) {
      const isMaven = rootFiles.has('pom.xml');

      const wrapper = isMaven
        ? rootFiles.has('mvnw')
          ? './mvnw'
          : 'mvn'
        : rootFiles.has('gradlew')
          ? './gradlew'
          : 'gradle';

      return {
        type: 'Java',
        language: 'java',
        framework: isMaven ? 'maven' : 'gradle',
        workingDirectory: '.',
        confidence: 0.75,
        setupCommand: isMaven ? `${wrapper} -DskipTests package` : `${wrapper} build -x test`,
        startCommand: isMaven ? `${wrapper} spring-boot:run` : `${wrapper} bootRun`,
        followupMessage: '',
      };
    }

    return { type: '', followupMessage: '' };
  }

  try {
    const packageJson = JSON.parse(packageFile.content);
    const scripts = packageJson?.scripts || {};
    const preferredScript = ['dev', 'start', 'preview'].find((script) => typeof scripts[script] === 'string');
    const projectDirectory = packageFile.path.split('/').slice(0, -1).join('/');

    const hasFileInProject = (name: string) =>
      normalizedFiles.some((file) => {
        const directory = file.path.split('/').slice(0, -1).join('/');
        return directory === projectDirectory && file.path.split('/').at(-1) === name;
      });

    const detectedManager = packageJson.packageManager?.split('@')[0];

    const packageManager =
      typeof detectedManager === 'string' && ['npm', 'pnpm', 'yarn', 'bun'].includes(detectedManager)
        ? detectedManager
        : hasFileInProject('pnpm-lock.yaml')
          ? 'pnpm'
          : hasFileInProject('yarn.lock')
            ? 'yarn'
            : hasFileInProject('bun.lockb') || hasFileInProject('bun.lock')
              ? 'bun'
              : 'npm';
    const installCommands: Record<string, string> = {
      npm: 'npm install --no-audit --no-fund',
      pnpm: 'pnpm install --no-frozen-lockfile',
      yarn: 'yarn install --non-interactive',
      bun: 'bun install',
    };

    const setupCommand = installCommands[packageManager] || installCommands.npm;
    const prefix = commandPrefix(projectDirectory);
    const startCommand = preferredScript ? `${prefix}${packageManager} run ${preferredScript}` : undefined;

    return {
      type: 'Node.js',
      language: 'javascript',
      framework:
        typeof packageJson?.dependencies?.next === 'string' || typeof packageJson?.devDependencies?.next === 'string'
          ? 'next'
          : typeof packageJson?.dependencies?.vite === 'string' ||
              typeof packageJson?.devDependencies?.vite === 'string'
            ? 'vite'
            : 'node',
      packageManager,
      workingDirectory: projectDirectory || '.',
      confidence: preferredScript ? 0.95 : 0.8,
      setupCommand: `${prefix}${setupCommand}`,
      startCommand,
      followupMessage: '',
    };
  } catch (error) {
    console.error('Error parsing package.json:', error);
    return { type: '', followupMessage: '' };
  }
}

export function createCommandsMessage(commands: ProjectCommands): UIMessage | null {
  if (!commands.setupCommand && !commands.startCommand) {
    return null;
  }

  let commandString = '';

  if (commands.setupCommand) {
    commandString += `
<boltAction type="shell">${commands.setupCommand}</boltAction>`;
  }

  if (commands.startCommand) {
    commandString += `
<boltAction type="start">${commands.startCommand}</boltAction>
`;
  }

  return createMessage({
    role: 'assistant',
    id: generateId(),
    text: `
${commands.followupMessage ? `\n\n${commands.followupMessage}` : ''}
<boltArtifact id="project-setup" title="Project Setup">
${commandString}
</boltArtifact>`,
  }) as UIMessage;
}

export function escapeBoltArtifactTags(input: string) {
  // Regular expression to match boltArtifact tags and their content
  const regex = /(<boltArtifact[^>]*>)([\s\S]*?)(<\/boltArtifact>)/g;

  return input.replace(regex, (match, openTag, content, closeTag) => {
    // Escape the opening tag
    const escapedOpenTag = openTag.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Escape the closing tag
    const escapedCloseTag = closeTag.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Return the escaped version
    return `${escapedOpenTag}${content}${escapedCloseTag}`;
  });
}

export function escapeBoltAActionTags(input: string) {
  // Regular expression to match boltArtifact tags and their content
  const regex = /(<boltAction[^>]*>)([\s\S]*?)(<\/boltAction>)/g;

  return input.replace(regex, (match, openTag, content, closeTag) => {
    // Escape the opening tag
    const escapedOpenTag = openTag.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Escape the closing tag
    const escapedCloseTag = closeTag.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Return the escaped version
    return `${escapedOpenTag}${content}${escapedCloseTag}`;
  });
}

export function escapeBoltTags(input: string) {
  return escapeBoltArtifactTags(escapeBoltAActionTags(input));
}

// We have this seperate function to simplify the restore snapshot process in to one single artifact.
export function createCommandActionsString(commands: ProjectCommands): string {
  if (!commands.setupCommand && !commands.startCommand) {
    // Return empty string if no commands
    return '';
  }

  let commandString = '';

  if (commands.setupCommand) {
    commandString += `
<boltAction type="shell">${commands.setupCommand}</boltAction>`;
  }

  if (commands.startCommand) {
    commandString += `
<boltAction type="start">${commands.startCommand}</boltAction>
`;
  }

  return commandString;
}
