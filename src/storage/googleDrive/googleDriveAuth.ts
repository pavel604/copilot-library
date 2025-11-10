/**
 * Google Drive OAuth2 authentication manager
 * Uses VS Code's built-in Google authentication provider for seamless sign-in
 */

import * as vscode from 'vscode';
import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';

export class GoogleDriveAuthManager {
    private oauth2Client: OAuth2Client | null = null;
    private readonly SCOPES = ['https://www.googleapis.com/auth/drive.file'];
    
    // Using VS Code's built-in OAuth client for Google
    private readonly CLIENT_ID = '216778518850-ot3u6rcbtb67djjgb8h09u82n0ljtsou.apps.googleusercontent.com';
    private readonly CLIENT_SECRET = 'GOCSPX-dummy'; // Not needed with VS Code auth
    
    constructor(private readonly context: vscode.ExtensionContext) {}
    
    
    /**
     * Authenticate with Google Drive using VS Code's built-in authentication
     * This provides a seamless sign-in experience with email/password/2FA
     */
    async authenticate(): Promise<OAuth2Client> {
        // Check for existing valid session
        const storedTokens = this.context.globalState.get<any>('googleDrive.tokens');
        
        if (storedTokens && await this.validateTokens(storedTokens)) {
            return this.createClientFromTokens(storedTokens);
        }
        
        // Use VS Code's built-in Google authentication
        try {
            const session = await vscode.authentication.getSession('google', this.SCOPES, { 
                createIfNone: true,
                clearSessionPreference: false
            });
            
            if (!session) {
                throw new Error('Authentication cancelled by user');
            }
            
            // Store tokens for future use
            const tokens = {
                access_token: session.accessToken,
                expiry_date: Date.now() + 3600000, // 1 hour from now
                session_id: session.id
            };
            
            await this.context.globalState.update('googleDrive.tokens', tokens);
            
            return this.createClientFromTokens(tokens);
        } catch (error) {
            if (error instanceof Error && error.message.includes('User did not consent')) {
                throw new Error('Google Drive authentication was cancelled. Please try again.');
            }
            throw error;
        }
    }
    
    /**
     * Validate stored tokens
     */
    private async validateTokens(tokens: any): Promise<boolean> {
        if (!tokens.expiry_date) {
            return false;
        }
        
        // Check if token expires in more than 5 minutes
        return tokens.expiry_date > Date.now() + 5 * 60 * 1000;
    }
    
    /**
     * Create OAuth2 client from stored tokens
     */
    private async createClientFromTokens(tokens: any): Promise<OAuth2Client> {
        this.oauth2Client = new google.auth.OAuth2(
            this.CLIENT_ID,
            this.CLIENT_SECRET
        );
        
        this.oauth2Client.setCredentials({
            access_token: tokens.access_token,
            expiry_date: tokens.expiry_date
        });
        
        // If we have a session ID, set up listener to refresh from VS Code auth
        if (tokens.session_id) {
            this.oauth2Client.on('tokens', async (newTokens: any) => {
                tokens.access_token = newTokens.access_token;
                tokens.expiry_date = newTokens.expiry_date;
                await this.context.globalState.update('googleDrive.tokens', tokens);
            });
        }
        
        return this.oauth2Client;
    }
    
    /**
     * Disconnect and clear stored credentials
     */
    async disconnect(): Promise<void> {
        try {
            if (this.oauth2Client) {
                try {
                    await this.oauth2Client.revokeCredentials();
                } catch (error) {
                    // Ignore revocation errors
                    console.error('Error revoking credentials:', error);
                }
            }
        } catch (error) {
            console.error('Error during disconnect:', error);
        }
        
        await this.context.globalState.update('googleDrive.tokens', undefined);
        this.oauth2Client = null;
    }
    
    /**
     * Check if user is authenticated
     */
    isAuthenticated(): boolean {
        const tokens = this.context.globalState.get<any>('googleDrive.tokens');
        return !!tokens?.access_token;
    }
    
    /**
     * Clear all stored credentials and tokens
     */
    async clearCredentials(): Promise<void> {
        await this.disconnect();
    }
}
