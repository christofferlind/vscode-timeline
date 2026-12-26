import tseslint from 'typescript-eslint';

export default tseslint.config(
    {
        ignores: [
            'out/**',
            'node_modules/**',
            '.vscode-test/**',
            'coverage/**',
            '**/*.js',
            '**/*.mjs',
            '**/*.cjs'
        ]
    },
    ...tseslint.configs.recommended,
    {
        files: ['src/**/*.ts'],
        rules: {
            curly: ['error', 'all'],
            eqeqeq: ['error', 'always'],
            semi: ['error', 'always'],
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    caughtErrors: 'none'
                }
            ],
            'no-restricted-syntax': [
                'error',
                {
                    selector: 'IfStatement > ExpressionStatement',
                    message: 'Statements must not share a line with if/else; use a block.'
                },
                {
                    selector: 'IfStatement > VariableDeclaration',
                    message: 'Statements must not share a line with if/else; use a block.'
                },
                {
                    selector: 'IfStatement > ReturnStatement',
                    message: 'Statements must not share a line with if/else; use a block.'
                },
                {
                    selector: 'IfStatement > ThrowStatement',
                    message: 'Statements must not share a line with if/else; use a block.'
                }
            ],
            camelcase: [
                'warn',
                {
                    properties: 'never',
                    ignoreDestructuring: true
                }
            ],
            '@typescript-eslint/naming-convention': [
                'warn',
                {
                    selector: 'default',
                    format: ['camelCase'],
                    leadingUnderscore: 'allow'
                },
                {
                    selector: 'variable',
                    format: ['camelCase', 'UPPER_CASE'],
                    leadingUnderscore: 'allow'
                },
                {
                    selector: 'parameter',
                    format: ['camelCase'],
                    leadingUnderscore: 'allow'
                },
                {
                    selector: 'typeLike',
                    format: ['PascalCase']
                },
                {
                    selector: 'objectLiteralProperty',
                    format: null
                },
                {
                    selector: 'typeProperty',
                    format: null
                },
                {
                    selector: 'classProperty',
                    format: null
                }
            ]
        }
    }
);
